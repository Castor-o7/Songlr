/* Tests for spreading untapped lines between the ones you did tap.
 * Run with:  node test/timing.test.js
 */
const fs = require("fs"), path = require("path");
const page = fs.readFileSync(path.join(__dirname, "..", "songlr.html"), "utf8");
const slice = (start, after) => {
  const i = page.indexOf(start), j = page.indexOf(after, i);
  if(i < 0 || j < 0) throw new Error("could not find " + start);
  return page.slice(i, j);
};
const src = slice("const LIGATURES", "\nfunction lev(")
          + slice("const singWeight", "\n/* ===================== tiny helpers");
const { fillTimings, linesFromText } = new Function(`${src}; return { fillTimings, linesFromText };`)();

let failed = 0;
function check(name, got, want){
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if(!ok) failed++;
  console.log((ok ? "  ok  " : "  FAIL") + " " + name + (ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`));
}
const r1 = x => Math.round(x*10)/10;
const times = L => L.map(l => r1(l.t));
const L = (...xs) => xs.map(x => typeof x === "string" ? {x} : x);

check("fewer than two taps: nothing to go on", fillTimings(L("a", "b", "c"), 100), null);
check("one tap is still not enough", fillTimings(L({x:"a", t:0}, "b", "c"), 100), null);

{ const out = fillTimings(L({x:"aaaa", t:10}, "aaaa", "aaaa", {x:"aaaa", t:40}), 0);
  check("equal lines are spread evenly between taps", times(out), [10, 20, 30, 40]);
  check("filled lines are marked, tapped ones are not", out.map(l => !!l.est), [false, true, true, false]);
}
{ const out = fillTimings(L({x:"a", t:0}, "aaaaaaaaaaaaaaaaaaaaaaaaaa", {x:"a", t:20}), 0);
  check("a line's share is by how much there is to sing", times(out), [0, r1(20*5/35), 20]);
}
{ const out = fillTimings(L({x:"aaaa", t:0}, {x:"aaaa", t:10}, "aaaa", "aaaa"), 0);
  check("the tail keeps the tapped pace", times(out), [0, 10, 20, 30]);
}
{ const out = fillTimings(L({x:"aaaa", t:0}, {x:"aaaa", t:10}, "aaaa", "aaaa"), 25);
  check("…but stays inside the video, with room to sing the last line", times(out), [0, 10, 14.3, 18.7]);
}
{ const out = fillTimings(L("aaaa", "aaaa", {x:"aaaa", t:20}, {x:"aaaa", t:30}), 0);
  check("lines before the first tap are spread back from it", times(out), [0, 10, 20, 30]);
}
{ const out = fillTimings(L("aaaa", "aaaa", {x:"aaaa", t:5}, {x:"aaaa", t:15}), 0);
  check("…and never before the start of the video", times(out), [0, 2.5, 5, 15]);
}
{ const out = fillTimings(L({x:"a", t:0, est:true}, {x:"a", t:5, est:true}, "a"), 0);
  check("old estimates are not taps", out, null);
}
{ const inp = L({x:"aaaa", t:0}, "aaaa", {x:"aaaa", t:20});
  fillTimings(inp, 0);
  check("the input is left alone", inp[1].t, undefined);
}
check("blank lines mark verses",
      linesFromText("one\ntwo\n\nthree\n\n\nfour  \n"), [{x:"one"},{x:"two"},{x:"three",brk:true},{x:"four",brk:true}]);
check("a leading blank line is not a verse", linesFromText("\n\none\ntwo"), [{x:"one"},{x:"two"}]);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
