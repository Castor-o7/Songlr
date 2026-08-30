/* Regression tests for playSegment's cueing, run with:  node test/cue.test.js
 *
 * These exist because the dictation can be wrong in a way you cannot hear. If
 * the video plays one part of the song while the sheet asks about another, it
 * does not sound broken — you just transcribe what you heard and are told you
 * were wrong. The only way that surfaces is a score you did not deserve, so it
 * is worth a test rather than a listen.
 *
 * playSegment is lifted straight out of index.html and given a stub player,
 * which keeps the page a single file with no build step and no test hooks in
 * it. The cost is that renaming the function or the one after it breaks the
 * extraction below, loudly.
 */
const fs = require("fs"), path = require("path");

const PAGE = path.join(__dirname, "..", "index.html");
const START = "function playSegment(from, to, onEnd){";
const AFTER = "\nfunction stopAll()";

function extract(){
  const s = fs.readFileSync(PAGE, "utf8");
  const i = s.indexOf(START), j = s.indexOf(AFTER, i);
  if(i < 0 || j < 0) throw new Error("could not find playSegment in index.html");
  return s.slice(i, j);
}

/* playSegment closes over `player`, `watchTimer`, `stopWatch`, `toast` and
   SEG_MIN, so it is rebuilt inside a scope that supplies them. */
const build = new Function("player", "toast", `
  const SEG_MIN = 1.0;
  let watchTimer = null;
  function stopWatch(){ if(watchTimer){ clearInterval(watchTimer); watchTimer = null; } }
  ${extract()}
  return playSegment;
`);

/* A stub of the YouTube player, faithful in the one respect that matters:
   seekTo is a request. `seekLag` is how long it takes getCurrentTime to admit
   the new position, and Infinity is a seek that is never answered. A player
   that has not started yet has no audible position to leak, so its seek takes
   effect before the first frame — as the real IFrame API does. */
function makePlayer({ pos, state, seekLag, ignoreFirstSeek, jumpTo, freezeAt }){
  let playing = state === 1, target = null, targetAt = 0, ticker = null, seeks = 0, jumped = false;
  const p = {
    getPlayerState: () => state,
    getCurrentTime: () => {
      if(target !== null && Date.now() - targetAt >= seekLag){
        pos = target; target = null; state = playing ? 1 : 2;
      }
      return pos;
    },
    seekTo: (t) => {
      seeks++;
      if(ignoreFirstSeek && seeks === 1) return;       // a fresh player that plays from the top anyway
      if(state === -1 || state === 5 || state === 0){ pos = t; return; }
      target = t; targetAt = Date.now();
    },
    playVideo:  () => { playing = true;  state = 1; },
    pauseVideo: () => { playing = false; state = 2; },
    stop: () => clearInterval(ticker),
  };
  ticker = setInterval(() => {
    if(!playing) return;
    if(freezeAt !== undefined && pos >= freezeAt) return;      // the clock stops reporting
    pos += 0.02;
    if(jumpTo !== undefined && !jumped && pos >= FROM + 1){ pos = jumpTo; jumped = true; }  // a mid-line jump
  }, 20);
  return p;
}

const CASES = [
  { name: "fresh player, never started",
    cfg: { pos: 0,     state: -1, seekLag: 120 },      ok: true },
  { name: "paused elsewhere, seek answered quickly",
    cfg: { pos: 210,   state:  2, seekLag: 150 },      ok: true },
  { name: "paused elsewhere, seek answered slowly",
    cfg: { pos: 210,   state:  2, seekLag: 1200 },     ok: true },
  { name: "paused elsewhere, seek never answered",
    cfg: { pos: 210,   state:  2, seekLag: Infinity }, ok: false },
  { name: "repeat, paused inside the segment already",
    cfg: { pos: 61.5,  state:  2, seekLag: 900 },      ok: true },
  { name: "next line, paused just before it starts",
    cfg: { pos: 59.88, state:  2, seekLag: 150 },      ok: true },
  /* The three ways the audio can drift off the line once it is playing. What
     was heard before the guard fired cannot be unheard, so these only insist
     that it stopped and said so — strayOk — not that nothing strayed. */
  { name: "fresh player ignores its first seek and plays from the top",
    cfg: { pos: 0, state: -1, seekLag: 120, ignoreFirstSeek: true }, ok: true, strayOk: true },
  { name: "clock jumps away mid-line",
    cfg: { pos: 210, state: 2, seekLag: 150, jumpTo: 90 },  ok: false, strayOk: true, quick: true },
  { name: "clock freezes mid-line",
    cfg: { pos: 210, state: 2, seekLag: 150, freezeAt: 61 }, ok: false, quick: true },
];

const FROM = 60, TO = 63;

function run(c){
  return new Promise(res => {
    const player = makePlayer(c.cfg);
    const t0 = Date.now();
    const toasts = [];
    const heard = [];
    const probe = setInterval(() => {
      if(player.getPlayerState() === 1) heard.push(player.getCurrentTime());
    }, 25);

    build(player, m => toasts.push(m))(FROM, TO, ok => {
      clearInterval(probe); player.stop();

      /* Nothing outside the line may ever reach the ear: that is the whole
         point. A line that did play must also start where it was asked to —
         a seek still in flight used to pass for an arrival whenever the old
         position happened to sit inside the segment, which began a repeat
         partway through the line. */
      const strayed = heard.filter(t => t < FROM - 0.5 || t > TO + 0.5);
      const first   = heard.length ? heard[0] : null;
      const late    = c.ok && (first === null || first > FROM + 0.5);

      const fails = [];
      if(ok !== c.ok)     fails.push(`reported ok=${ok}, wanted ${c.ok}`);
      if(strayed.length && !c.strayOk) fails.push(`played ${strayed.length} sample(s) outside the line, e.g. ${strayed[0].toFixed(2)}s`);
      if(c.strayOk && strayed.length > 20) fails.push(`kept playing outside the line for ${strayed.length} samples`);
      if(c.quick && Date.now() - t0 > (TO - FROM) * 2000 + 4500) fails.push("took too long to give up");
      if(late)            fails.push(`started at ${first === null ? "never" : first.toFixed(2) + "s"}, wanted ${FROM}s`);
      if(!c.ok && !toasts.length) fails.push("gave up without telling anyone");

      console.log(`${fails.length ? "FAIL" : "  ok"}  ${c.name}`);
      fails.forEach(f => console.log(`        ${f}`));
      res(!fails.length);
    });
  });
}

(async () => {
  const results = [];
  for(const c of CASES) results.push(await run(c));
  const bad = results.filter(r => !r).length;
  console.log(bad ? `\n${bad} of ${results.length} failed` : `\nall ${results.length} passed`);
  process.exit(bad ? 1 : 0);
})();
