#!/usr/bin/env python3
"""
songlr.py — a small local server for working on Songlr.

The page is a single static HTML file and does all the real work in the
browser, talking straight to YouTube's oEmbed and to LRCLIB for lyrics. Both
answer cross-origin requests, so the page needs no server of its own and the
published copy lives on GitHub Pages.

This script exists for local development only, and for one reason: the
YouTube iframe player is handed `origin: location.origin`, and from a file://
URL that origin is the string "null" and the player refuses to start. Opening
the page over http://127.0.0.1 is what makes the embed work at all.

Nothing is written to disk and nothing leaves this machine except the page's
own requests to YouTube and LRCLIB. Scores and songs stay in localStorage.

    python3 songlr.py

Ctrl-C stops it.
"""

import argparse
import errno
import sys
import threading
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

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


class Handler(BaseHTTPRequestHandler):
    server_version = "songlr"
    protocol_version = "HTTP/1.1"     # every response below sets Content-Length
    root = None                       # set in main()
    page = None
    quiet = False

    def log_message(self, fmt, *args):
        if not self.quiet:
            sys.stderr.write("  %s\n" % (fmt % args))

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
        try:
            self.static(urllib.parse.urlsplit(self.path).path)
        except BrokenPipeError:
            pass                                  # the tab navigated away mid-response
        except Exception as e:                    # never take the server down for one bad request
            self.log_message("!! %s: %s", type(e).__name__, e)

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


def main():
    ap = argparse.ArgumentParser(description="Local server for Songlr.")
    ap.add_argument("--port", type=int, default=8765,
                    help="starting port; the next few are tried if it is taken")
    ap.add_argument("--file", help="which HTML file to serve at / (default: index.html)")
    ap.add_argument("--no-open", action="store_true", help="do not open a browser")
    ap.add_argument("--quiet", action="store_true", help="do not log requests")
    args = ap.parse_args()

    root = Path(__file__).resolve().parent
    page = Path(args.file).resolve() if args.file else root / "index.html"
    if not page.is_file():
        sys.exit("No page to serve at %s — pass one with --file." % page)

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

    # flush explicitly: stdout is block-buffered when it is not a terminal, so
    # `python3 songlr.py > log &` would otherwise show nothing until it exits
    print("\n".join(["Songlr is running.",
                     "  open      %s" % url,
                     "  serving   %s" % page.name,
                     "  stop      Ctrl-C"]), flush=True)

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
