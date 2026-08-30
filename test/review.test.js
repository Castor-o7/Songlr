/* Tests for the review scheduler: which missed lines come back, and when.
 * Run with:  node test/review.test.js
 */
const fs = require("fs"), path = require("path");

const PAGE = path.join(__dirname, "..", "songlr.html");
const page = fs.readFileSync(PAGE, "utf8");
const slice = (start, after) => {
  const i = page.indexOf(start), j = page.indexOf(after, i);
  if(i < 0 || j < 0) throw new Error("could not find " + start);
  return page.slice(i, j);
};
/* norm() lives in the scoring section; the scheduler keys lines by it. */
const src = slice("const LIGATURES", "\nfunction lev(")
          + slice("const REVIEW_MISS", "\n/* ===================== tiny helpers");

const { reviewNote, reviewDue, reviewKey } =
  new Function(`${src}; return { reviewNote, reviewDue, reviewKey };`)();

let failed = 0;
function check(name, got, want){
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if(!ok) failed++;
  console.log((ok ? "  ok  " : "  FAIL") + " " + name + (ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`));
}
const D0 = "2026-08-29", D1 = "2026-08-30", D2 = "2026-08-31", D5 = "2026-09-03";
const due = (r, d) => reviewDue(r, d).map(e => e.x);

{ const r = {};
  check("a good line never enters review", reviewNote(r, "s", "Il pleut", 90, D0), false);
  check("…and the pile stays empty", Object.keys(r).length, 0);
}
{ const r = {};
  reviewNote(r, "s", "Il pleut", 40, D0);
  check("a missed line is due at once", due(r, D0), ["Il pleut"]);
  reviewNote(r, "s", "Il pleut", 100, D0);
  check("one clean pass, same day: not due until tomorrow", due(r, D0), []);
  check("…and it is due tomorrow", due(r, D1), ["Il pleut"]);
  check("a second pass that same day does not count", reviewNote(r, "s", "Il pleut", 100, D0), false);
  check("…so it is still in the pile", Object.keys(r).length, 1);
  check("a pass on a second day graduates it", reviewNote(r, "s", "Il pleut", 95, D1), true);
  check("…and it is gone", Object.keys(r).length, 0);
}
{ const r = {};
  reviewNote(r, "s", "Il pleut", 40, D0);
  reviewNote(r, "s", "Il pleut", 100, D0);
  reviewNote(r, "s", "Il pleut", 20, D1);
  check("a miss resets the streak", r[reviewKey("s","Il pleut")].streak, 0);
  check("…and counts the miss", r[reviewKey("s","Il pleut")].misses, 2);
  check("…so it is due again at once", due(r, D1), ["Il pleut"]);
}
{ const r = {};
  reviewNote(r, "s", "Il pleut", 40, D0);
  check("a middling score neither passes nor fails", reviewNote(r, "s", "Il pleut", 70, D1), false);
  check("…the line waits, still due", due(r, D1), ["Il pleut"]);
}
{ const r = {};
  reviewNote(r, "s", "Très puissante, (Rome)", 10, D0);
  reviewNote(r, "s", "tres puissante rome", 100, D1);
  reviewNote(r, "s", "TRÈS PUISSANTE (ROME)!", 100, D2);
  check("keys ignore case, accents, brackets and punctuation", Object.keys(r).length, 0);
}
{ const r = {};
  reviewNote(r, "a", "la mer", 10, D0);
  reviewNote(r, "b", "la mer", 10, D0);
  check("the same words in two songs are two lines", Object.keys(r).length, 2);
}
{ const r = {};
  reviewNote(r, "s", "one",   30, D1);
  reviewNote(r, "s", "two",   30, D0);
  reviewNote(r, "s", "three", 30, D0); reviewNote(r, "s", "three", 30, D1);
  check("most-missed first, then longest waiting", due(r, D5), ["three", "two", "one"]);
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
