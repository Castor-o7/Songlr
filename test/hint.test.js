/* Tests for the hint ladder.
 * Run with:  node test/hint.test.js
 *
 * As in the other test files, the functions are lifted out of songlr.html so
 * the page stays a single file with no build step and no test hooks in it.
 */
const fs = require("fs"), path = require("path");

const PAGE  = path.join(__dirname, "..", "songlr.html");
const START = "const HINT_COST";
const AFTER = "\n/* ===================== levels & badges";

const src = (() => {
  const s = fs.readFileSync(PAGE, "utf8");
  const i = s.indexOf(START), j = s.indexOf(AFTER, i);
  if(i < 0 || j < 0) throw new Error("could not find the hint section in songlr.html");
  return s.slice(i, j);
})();

const { hintText, HINT_COST } = new Function(`${src}; return { hintText, HINT_COST };`)();

let failed = 0;
function check(name, got, want){
  const ok = got === want;
  if(!ok) failed++;
  console.log((ok ? "  ok  " : "  FAIL") + " " + name + (ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`));
}

const line = "Molto potente ma molto tempo fa";
check("no rung, no hint",            hintText(line, 0), "");
check("shape: one dash per letter",  hintText(line, 1), "_____ _______ __ _____ _____ __");
check("first letters keep case",     hintText(line, 2), "M____ p______ m_ m____ t____ f_");
check("reveal is the line itself",   hintText(line, 3), line);

check("apostrophes and hyphens are structure, not letters",
      hintText("L'été, peut-être", 1), "_'___, ____-____");
check("first letters see through the apostrophe",
      hintText("L'été, peut-être", 2), "L'é__, p___-ê___");
check("accents count as one letter",
      hintText("cœur brûlé", 1), "____ _____");
check("a decomposed accent still counts as one letter",
      hintText("brúlé", 1), "_____");
check("bracketed backing vocals are not hinted",
      hintText("Très puissante (Rome) mais [Refrain]", 1), "____ _________ ____");
check("bracketed backing vocals are not revealed either",
      hintText("Très puissante (Rome)", 3), "Très puissante");
check("a one-letter word is given whole by the first-letters rung",
      hintText("à la mer", 2), "à l_ m__");
check("digits are shown as they are",
      hintText("les 3 rois", 1), "___ 3 ____");

check("rung costs climb",            HINT_COST.join(","), "0,2,6");

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
