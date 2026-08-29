#!/usr/bin/env python3
"""
songlr.py — the small local server that stands behind Songlr.

The page is a single static HTML file and does all the real work in the browser.
This server exists for exactly two lookups the browser is not allowed to make
on its own, because neither upstream sends CORS headers:

    /api/meta?v=<id>              -> YouTube oEmbed: the video's title + channel
    /api/lyrics?track=&artist=    -> LRCLIB search: words, and timings when they exist
    /api/lyrics?q=<free text>     -> the same search, one loose query instead of two fields

It also serves the HTML itself, which matters more than it looks: the YouTube
iframe player is handed `origin: location.origin`, and from a file:// URL that
origin is the string "null" and the player refuses to start. Opening the page
over http://127.0.0.1 is what makes the embed work at all.

Nothing is written to disk and nothing is sent anywhere except the two upstreams
above. Your scores and songs stay in the browser's localStorage, as before.

    python3 songlr.py

Ctrl-C stops it.
"""

import argparse
import errno
import json
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# LRCLIB asks that clients identify themselves, and it is a free service run by
# volunteers — so we say who we are and we cache, rather than hammering it.
USER_AGENT = "Songlr/1.0 (local practice tool; https://github.com/)"

UPSTREAM_TIMEOUT = 10        # seconds; the page gives up on its own at ~6s for the player
MAX_BODY = 4 * 1024 * 1024   # a lyrics search should never be megabytes
MAX_RESULTS = 20             # the page scores them all and shows the best 6
META_TTL = 60 * 60           # a video title does not change while you are timing it
LYRICS_TTL = 15 * 60

# Only the fields the page actually reads. Trimming keeps the payload small and
# means nothing incidental from upstream gets forwarded into the browser.
LYRIC_FIELDS = ("trackName", "artistName", "albumName", "duration",
                "instrumental", "plainLyrics", "syncedLyrics")

VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
SERVE_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


class Upstream(Exception):
    """A lookup failed somewhere out on the internet rather than in here.

    The wording of these matters. songlr_1.html sorts failures by matching
    /no network|timed out|upstream/ against the message, and shows the user a
    different sentence depending on which side broke — so keep one of those
    three phrases in anything that is genuinely not the user's fault.
    """

    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code        # upstream HTTP status, when there was one


def get_json(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=UPSTREAM_TIMEOUT) as r:
            raw = r.read(MAX_BODY + 1)
    except urllib.error.HTTPError as e:          # subclass of URLError — must come first
        raise Upstream("upstream returned %d" % e.code, code=e.code)
    except socket.timeout:
        raise Upstream("the request timed out")
    except urllib.error.URLError as e:
        reason = getattr(e, "reason", e)
        if isinstance(reason, (socket.timeout, TimeoutError)):
            raise Upstream("the request timed out")
        raise Upstream("no network (%s)" % reason)
    except OSError as e:
        raise Upstream("no network (%s)" % e)

    if len(raw) > MAX_BODY:
        raise Upstream("upstream sent more data than we will read")
    try:
        return json.loads(raw.decode("utf-8", "replace"))
    except ValueError:
        raise Upstream("upstream sent something that was not JSON")


# ---------------------------------------------------------------- tiny cache
_cache = {}
_cache_lock = threading.Lock()


def cached(key, ttl, produce):
    now = time.monotonic()
    with _cache_lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
    # produced outside the lock on purpose: one slow upstream should not stall
    # every other request the page has in flight
    value = produce()
    with _cache_lock:
        _cache[key] = (time.monotonic(), value)
        if len(_cache) > 256:
            for k in sorted(_cache, key=lambda k: _cache[k][0])[:64]:
                _cache.pop(k, None)
    return value


class Handler(BaseHTTPRequestHandler):
    server_version = "songlr"
    protocol_version = "HTTP/1.1"     # every response below sets Content-Length
    root = None                       # set in main()
    page = None
    quiet = False

    # -------------------------------------------------------------- plumbing
    def log_message(self, fmt, *args):
        if not self.quiet:
            sys.stderr.write("  %s\n" % (fmt % args))

    def send_json(self, obj, code=200):
        self._send(code, "application/json; charset=utf-8",
                   json.dumps(obj).encode("utf-8"))

    def _send(self, code, ctype, body):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        parts = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(parts.query)
        try:
            if parts.path == "/api/meta":
                return self.api_meta(q)
            if parts.path == "/api/lyrics":
                return self.api_lyrics(q)
            if parts.path.startswith("/api/"):
                return self.send_json({"error": "no such endpoint"}, 404)
            return self.static(parts.path)
        except BrokenPipeError:
            pass                                  # the tab navigated away mid-response
        except Exception as e:                    # never take the server down for one bad request
            self.log_message("!! %s: %s", type(e).__name__, e)
            try:
                self.send_json({"error": "the local server hit an unexpected error"}, 500)
            except Exception:
                pass

    # ------------------------------------------------------------- endpoints
    def api_meta(self, q):
        vid = (q.get("v") or [""])[0].strip()
        if not VIDEO_ID.match(vid):
            return self.send_json({"error": "that is not a YouTube video id"}, 400)

        url = "https://www.youtube.com/oembed?" + urllib.parse.urlencode({
            "url": "https://www.youtube.com/watch?v=" + vid,
            "format": "json",
        })
        try:
            data = cached(("meta", vid), META_TTL, lambda: get_json(url))
        except Upstream as e:
            # oEmbed answers 400 for an id it cannot resolve and 401/403 for one
            # the owner has locked down — none of which are network trouble. The
            # wording must avoid "upstream"/"no network"/"timed out" or the page
            # tells the user their internet is down when the link is just bad.
            if e.code in (400, 401, 403, 404):
                return self.send_json(
                    {"error": "that video is not available — check the link, "
                              "or it may be private, deleted or region-locked"}, 404)
            return self.send_json({"error": str(e)}, 502)

        self.send_json({
            "title": (data.get("title") or "").strip(),
            "author": (data.get("author_name") or "").strip(),
        })

    def api_lyrics(self, q):
        def first(name):
            return (q.get(name) or [""])[0].strip()

        free, track, artist = first("q"), first("track"), first("artist")
        if free:
            params = {"q": free}
        elif track:
            params = {"track_name": track}
            if artist:
                params["artist_name"] = artist
        else:
            return self.send_json({"error": "nothing to search for"}, 400)

        url = "https://lrclib.net/api/search?" + urllib.parse.urlencode(params)
        try:
            rows = cached(("lyrics", url), LYRICS_TTL, lambda: get_json(url))
        except Upstream as e:
            return self.send_json({"error": str(e)}, 502)

        if not isinstance(rows, list):
            rows = []
        results = [{k: r.get(k) for k in LYRIC_FIELDS}
                   for r in rows[:MAX_RESULTS] if isinstance(r, dict)]
        self.send_json({"results": results})

    # ---------------------------------------------------------------- static
    def static(self, path):
        name = urllib.parse.unquote(path).lstrip("/")
        target = self.page if name in ("", "index.html") else (self.root / name)

        try:
            target = target.resolve()
            target.relative_to(self.root.resolve())      # no climbing out of the folder
        except (ValueError, OSError):
            return self._send(403, "text/plain; charset=utf-8", b"nope\n")

        ctype = SERVE_TYPES.get(target.suffix.lower())
        if ctype is None or not target.is_file():
            return self._send(404, "text/plain; charset=utf-8", b"not found\n")
        self._send(200, ctype, target.read_bytes())


def pick_page(root):
    """Whichever songlr*.html was edited most recently — that is the live one."""
    exact = root / "songlr.html"
    if exact.is_file():
        return exact
    found = sorted(root.glob("songlr*.html"), key=lambda p: p.stat().st_mtime)
    return found[-1] if found else None


def main():
    ap = argparse.ArgumentParser(description="Local server for Songlr.")
    ap.add_argument("--port", type=int, default=8765,
                    help="starting port; the next few are tried if it is taken")
    ap.add_argument("--file", help="which HTML file to serve at / (default: newest songlr*.html)")
    ap.add_argument("--no-open", action="store_true", help="do not open a browser")
    ap.add_argument("--quiet", action="store_true", help="do not log requests")
    args = ap.parse_args()

    root = Path(__file__).resolve().parent
    page = Path(args.file).resolve() if args.file else pick_page(root)
    if page is None or not page.is_file():
        sys.exit("No songlr HTML file found in %s — pass one with --file." % root)

    Handler.root, Handler.page, Handler.quiet = root, page, args.quiet

    httpd = None
    for port in range(args.port, args.port + 12):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError as e:
            if e.errno not in (errno.EADDRINUSE, errno.EACCES):
                raise
    if httpd is None:
        sys.exit("Ports %d-%d are all busy." % (args.port, args.port + 11))

    httpd.daemon_threads = True
    url = "http://127.0.0.1:%d/" % httpd.server_address[1]
    others = [p.name for p in sorted(root.glob("songlr*.html")) if p != page]

    # flush explicitly: stdout is block-buffered when it is not a terminal, so
    # `python3 songlr.py > log &` would otherwise show nothing until it exits
    banner = ["Songlr is running.",
              "  open      %s" % url,
              "  serving   %s" % page.name]
    if others:
        banner.append("  ignoring  %s" % ", ".join(others))
    banner.append("  stop      Ctrl-C")
    print("\n".join(banner), flush=True)

    if not args.no_open:
        threading.Timer(0.5, webbrowser.open, (url,)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
