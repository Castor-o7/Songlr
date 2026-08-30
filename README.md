# Songlr — dictée musicale

Listen to a song one line at a time, write down what you hear, get scored.
Transcription is one of the best-evidenced ways to build listening fluency in
a language; Songlr makes it feel like a game.

**Play it:** https://castor-o7.github.io/Songlr/

- Paste a YouTube link. Songlr reads the title, finds the words and timings on
  [LRCLIB](https://lrclib.net), and sets the song up. If only the words exist,
  tap the start of a few lines and it spreads the rest.
- Three warm-ups (spoken by your browser) need no setup at all.
- Forgiving scoring: accents, ligatures and punctuation don't matter; a
  misspelling you clearly *heard* is a near miss, not a zero.
- A hint ladder when a line won't come — shape, first letters, reveal.
- Lines you miss come back for spaced review until you get them right on two
  different days.
- XP, ranks, badges, streaks. Everything lives in your browser's localStorage;
  nothing is uploaded anywhere.

## Running it locally

The whole app is `index.html`. It can't be opened as a `file://` URL because
the YouTube player refuses a `null` origin, so serve it:

```
python3 songlr.py
```

That starts a tiny static server on http://127.0.0.1:8765 and opens it.

## Tests

Plain Node, no dependencies. Each file lifts the functions it tests straight
out of `index.html`:

```
for t in test/*.test.js; do node $t; done
```

## Lyrics

Songlr fetches lyrics from LRCLIB on demand and stores them only in your
browser. Use it with material you have the right to use.
