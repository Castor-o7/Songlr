/* Tests for the scorer and for which lines are dictation at all.
 * Run with:  node test/grade.test.js
 *
 * The case that prompted these: LRCLIB's "Rome" opens with four bare (Rome)
 * stamps and then puts (Rome) at the end of every chorus line. Songlr asked
 * for a backing vocal as if it were a lyric, and docked you a word on every
 * line you got right.
 *
 * As in cue.test.js, the functions are lifted out of index.html so the page
 * stays a single file with no build step and no test hooks in it.
 */
const fs = require("fs"), path = require("path");

const PAGE  = path.join(__dirname, "..", "index.html");
const START = "const LIGATURES";
const AFTER = "\n/* ===================== levels & badges";

const src = (() => {
  const s = fs.readFileSync(PAGE, "utf8");
  const i = s.indexOf(START), j = s.indexOf(AFTER, i);
  if(i < 0 || j < 0) throw new Error("could not find the scoring section in index.html");
  return s.slice(i, j);
})();

const { grade, refTokens, hasRequiredWords, tokens, soundKey, langKey } =
  new Function(`${src}; return { grade, refTokens, hasRequiredWords, tokens, soundKey, langKey };`)();

let failed = 0;
function check(name, got, want){
  const ok = got === want;
  if(!ok) failed++;
  console.log(`${ok ? "  ok" : "FAIL"}  ${name}`);
  if(!ok) console.log(`        got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
}
function pct(ref, hyp){ return Math.round(grade(ref, hyp).score * 100); }
function kinds(ref, hyp){ return grade(ref, hyp).ops.map(o => o.k).join(" "); }

/* --- which lines are worth asking for ----------------------------------- */
check("a bare backing vocal is not a line", hasRequiredWords("(Rome)"), false);
check("nor is a section marker",            hasRequiredWords("[Refrain]"), false);
check("nor is a lone flourish",             hasRequiredWords("♪"), false);
check("a line with words in it is",         hasRequiredWords("Molto potente ma molto tempo fa (Rome)"), true);
check("brackets do not eat the line",       hasRequiredWords("(Oh) mais on m'a dit"), true);

/* --- the line from the bug ---------------------------------------------- */
const ROME = "Molto potente ma molto tempo fa (Rome)";
check("the words that matter, and nothing else, is 100%",
      pct(ROME, "Molto potente ma molto tempo fa"), 100);
check("writing the backing vocal too is still 100%",
      pct(ROME, "Molto potente ma molto tempo fa Rome"), 100);
check("the skipped backing vocal is shown, not scored",
      kinds(ROME, "Molto potente ma molto tempo fa"), "ok ok ok ok ok ok skip");
check("half the words is still half",
      pct(ROME, "Molto potente ma"), 50);

/* --- required words are as strict as they were -------------------------- */
check("a missed word still costs",   pct("Des bâtiments en très mauvais état", "Des bâtiments en très mauvais"), 83);
check("a wrong word still costs",    pct("Jadis au top", "Jadis au flop") < 100, true);
check("a near miss is still near",   pct("Ho visto tutto Antonioni", "Ho visto tuto Antonioni") >= 95, true);
/* "aujourd'hui" is two tokens: tokens() splits on apostrophes as well. */
check("padding it out still costs",  pct("Jadis au top", "Jadis au top aujourd'hui pas"), 50);
check("ligature folding survives",   pct("mon cœur", "mon coeur"), 100);

/* --- bracket marking ----------------------------------------------------- */
check("brackets mark, they do not delete",
      JSON.stringify(refTokens("fa (Rome)")),
      JSON.stringify([{w:"fa",opt:false},{w:"rome",opt:true}]));
check("an unclosed bracket is just punctuation",
      JSON.stringify(refTokens("fa (Rome")),
      JSON.stringify([{w:"fa",opt:false},{w:"rome",opt:false}]));

/* language-aware near misses: right to the ear, wrong on paper */
const kindsL = (ref, hyp, lang) => grade(ref, hyp, lang).ops.map(o => o.k).join(" ");
check("a silent final letter is a near miss in French",     kindsL("le toit", "le toi", "French"), "ok near");
check("…but not when no language is known",                 kindsL("un beau chateau", "un bo chato"), "ok bad bad");
check("eau and o sound alike",                              kindsL("un beau chateau", "un bo chato", "French"), "ok near near");
check("nasal vowels fold together",                         kindsL("en avant", "an avent", "French"), "near near");
check("b and v are one sound in Spanish",                   kindsL("la vaca", "la baca", "Spanish"), "ok near");
check("ll and y are one sound in Spanish",                  kindsL("la calle", "la caye", "es"), "ok near");
check("a word that sounds different is still wrong",        kindsL("le chat", "le chien", "French"), "ok bad");
check("a sound-alike scores well but not perfectly",        grade("le toit", "le toi", "French").score > 0.85 && grade("le toit", "le toi", "French").score < 1, true);
check("the mark says it sounded right",                     grade("un beau", "un bo", "French").ops[1].snd, true);
check("an ordinary spelling wobble is not flagged as sound", !!grade("ville", "vile", "French").ops[0].snd, false);
check("language names and codes both resolve",             [langKey("French"), langKey("fr-FR"), langKey("Spanish"), langKey("es"), langKey("German")].join(","), "fr,fr,es,es,");
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
