/* Tests for the streak counter.   Run with:  node test/streak.test.js */
const fs = require("fs"), path = require("path");
const page = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const i = page.indexOf("function streakOf"), j = page.indexOf("\n/* ===================== tiny helpers", i);
const { streakOf } = new Function(`${page.slice(i, j)}; return { streakOf };`)();

let failed = 0;
function check(name, got, want){
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if(!ok) failed++;
  console.log((ok ? "  ok  " : "  FAIL") + " " + name + (ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`));
}
check("no days, no streak",                    streakOf([], "2026-08-29"), {n:0, today:false});
check("today alone is a streak of one",         streakOf(["2026-08-29"], "2026-08-29"), {n:1, today:true});
check("three days ending today",                streakOf(["2026-08-27","2026-08-28","2026-08-29"], "2026-08-29"), {n:3, today:true});
check("yesterday's run is still alive today",   streakOf(["2026-08-27","2026-08-28"], "2026-08-29"), {n:2, today:false});
check("a gap of a day breaks it",               streakOf(["2026-08-26","2026-08-27"], "2026-08-29"), {n:0, today:false});
check("older gaps do not count",                streakOf(["2026-08-20","2026-08-28","2026-08-29"], "2026-08-29"), {n:2, today:true});
check("order of the list does not matter",      streakOf(["2026-08-29","2026-08-27","2026-08-28"], "2026-08-29"), {n:3, today:true});
check("a month boundary is just another day",   streakOf(["2026-08-31","2026-09-01"], "2026-09-01"), {n:2, today:true});
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
