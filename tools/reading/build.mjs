// Makes the reading file: for each word of the dictionary, how it can be used in a sentence and how common it is, which is
// what the search orders its answers by.   node tools/reading/build.mjs   (after dict:build, which it reads)
//   The dictionary itself says which words there are, and how often each is heard (FrequencyWords).
//   SCOWL (the wordlist-english package) says how common a word is, in eight steps.
//   WordNet (the wordnet-db package) says what kinds of word it can be, and how often its own text uses each.
//
// apps/web/public/dict/reading.<hash>.bin: "ARSMREAD", u32 count, u32 length of a JSON head, the head, then two columns:
//   way of use (u16, an index into head.uses) and price (u8, twentieths). One row for each word of the dictionary, A to Z,
//   and then one for each term of the classes. head.uses: each a list of [tag, cost]. The tags are in packages/engine/src/grammar.ts.
import { readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants } from 'node:zlib';
import { TAGS } from '../../packages/engine/src/grammar.ts';
import { decodeDict, decodeClasses } from '../dict-build/src/format.ts';
export const hash = (w) => { let h = 2166136261; for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return (h ^ (h >>> 15)) >>> 0; };
const here = new URL('./', import.meta.url), at = (p) => new URL(p, here), SCOWL = at('node_modules/wordlist-english/'), WN = at('node_modules/wordnet-db/dict/'), read = (u) => readFileSync(u, 'utf8');
const set = (s) => new Set(s.trim().split(/\s+/));

/* ---- which words, and how common ---- */
const level = new Map();
for (const l of [10, 20, 35, 40, 50, 55, 60, 70]) for (const f of ['english', 'american', 'british', 'canadian', 'australian']) for (const w of JSON.parse(read(new URL(`${f}-words-${l}.json`, SCOWL)))) if (/^[a-z]+$/.test(w) && !level.has(w)) level.set(w, l);
const TWO = set('ad ah am an as at ax be by do eh em ex go ha he hi hm ho id if in is it la lo ma me mu my no of oh on or ox pa pi re so to uh um up us we ye yo ow');
const NOT = set('hhd dkl ql cs csc els sax wot aeq col exes ens ell sou sol xis tho mes bub dob maw nae och oik uni wop fag poe ert bel gey jor ked gre sim ism mic mac vac rep lib bod biz oms ide ides ins une des les las los del von der das die ist mea res mus sus hon lam lat nim nth tod tun vis wis yid zed cwm nys oer eer tother shan ser sen sept pst psst brr brrr mos dos nos hes ems ops ons ups ads pis mus nus xis ooh hmm shh erg ergs');
for (const w of [...level.keys()]) if ((w.length === 1 && w !== 'a' && w !== 'i' && w !== 'o') || (w.length === 2 && !TWO.has(w)) || (NOT.has(w) && w !== 'die')) level.delete(w);
level.set('i', 10); level.set('o', 50); level.set('id', 50); level.set('re', 60); level.set('em', 60); level.set('mu', 60); level.set('pi', 40);

/* ---- WordNet: lemmas by part of speech, with their senses and how often its own text uses each ---- */
const POS = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' }, use = new Map(), lemma = { n: new Map(), v: new Map(), a: new Map(), r: new Map() }, gloss = {}, file = {}, frames = new Map(), seen = new Map(), bySense = new Map();
for (const line of read(new URL('index.sense', WN)).split('\n')) { const m = /^([^%]+)%(\d):\S+ (\d+) (\d+) (\d+)/.exec(line); if (!m) continue; const k = 'nvara'[m[2] - 1], a = m[1] + ' ' + k; use.set(a, (use.get(a) ?? 0) + +m[5]); bySense.set(a + ' ' + m[3], +m[5]); }
for (const [name, k] of Object.entries(POS)) {
  gloss[k] = new Map(); file[k] = new Map();
  for (const line of read(new URL('data.' + name, WN)).split('\n')) {
    if (!line || line[0] === ' ') continue; const id = line.slice(0, 8), bar = line.indexOf('|'), g = line.slice(bar + 1).trim(); gloss[k].set(id, g); file[k].set(id, +line.slice(9, 11));
    if (k === 'v') { const f = line.slice(0, bar).trim().split(' '), i = f.indexOf('+', f.lastIndexOf('0000') > 0 ? 0 : 0); const tail = line.slice(0, bar).match(/(?: \+ \d\d [0-9a-f]{2})+\s*$/); frames.set(id, tail ? [...tail[0].matchAll(/\+ (\d\d)/g)].map((m) => +m[1]) : []); }
    for (const w of g.toLowerCase().match(/[a-z]+/g) ?? []) seen.set(w, (seen.get(w) ?? 0) + 1);
  }
  for (const line of read(new URL('index.' + name, WN)).split('\n')) { if (!line || line[0] === ' ') continue; const f = line.trim().split(' '), n = +f[2]; if (!/^[a-z]+$/.test(f[0])) continue; lemma[k].set(f[0], f.slice(f.length - n)); }
}
const share = (w, k) => { const l = lemma[k].get(w); return l ? (use.get(w + ' ' + k) ?? 0) + 0.3 * l.length : 0; };

/* ---- how each word can be used ---- */
const IRR = `be was been|begin began begun|bend bent bent|bind bound bound|bite bit bitten|bleed bled bled|blow blew blown|break broke broken|breed bred bred|bring brought brought|build built built|burn burnt burnt|buy bought bought|catch caught caught|choose chose chosen|cling clung clung|come came come|creep crept crept|deal dealt dealt|dig dug dug|draw drew drawn|dream dreamt dreamt|drink drank drunk|drive drove driven|eat ate eaten|fall fell fallen|feed fed fed|feel felt felt|fight fought fought|find found found|flee fled fled|fling flung flung|fly flew flown|forbid forbade forbidden|forget forgot forgotten|forgive forgave forgiven|freeze froze frozen|get got got|give gave given|go went gone|grind ground ground|grow grew grown|hang hung hung|hear heard heard|hide hid hidden|hold held held|keep kept kept|kneel knelt knelt|know knew known|lay laid laid|lead led led|leap leapt leapt|learn learnt learnt|leave left left|lend lent lent|lie lay lain|light lit lit|lose lost lost|make made made|mean meant meant|meet met met|pay paid paid|ride rode ridden|ring rang rung|rise rose risen|run ran run|say said said|see saw seen|seek sought sought|sell sold sold|send sent sent|shake shook shaken|shine shone shone|shoot shot shot|shrink shrank shrunk|sing sang sung|sink sank sunk|sit sat sat|sleep slept slept|slide slid slid|sling slung slung|smell smelt smelt|sneak snuck snuck|speak spoke spoken|speed sped sped|spell spelt spelt|spend spent spent|spill spilt spilt|spin spun spun|spoil spoilt spoilt|spring sprang sprung|stand stood stood|steal stole stolen|stick stuck stuck|sting stung stung|stink stank stunk|strike struck struck|string strung strung|swear swore sworn|sweep swept swept|swell swelled swollen|swim swam swum|swing swung swung|take took taken|teach taught taught|tear tore torn|tell told told|think thought thought|throw threw thrown|tread trod trodden|understand understood understood|wake woke woken|wear wore worn|weave wove woven|weep wept wept|win won won|wind wound wound|wring wrung wrung|write wrote written|beat beat beaten|do did done|have had had|undo undid undone|show showed shown|sew sewed sewn|sow sowed sown|slay slew slain|shear sheared shorn|strive strove striven|unwind unwound unwound|withdraw withdrew withdrawn|overcome overcame overcome|become became become|shed shed shed|put put put|set set set|cut cut cut|hit hit hit|hurt hurt hurt|let let let|shut shut shut|cast cast cast|cost cost cost|burst burst burst|split split split|spread spread spread|quit quit quit|rid rid rid|read read read|bet bet bet|bid bid bid|thrust thrust thrust|slit slit slit|wed wed wed|shoe shod shod|rend rent rent|bear bore born|forsake forsook forsaken|foresee foresaw foreseen|bereave bereft bereft|cleave cleft cloven`.split('|').map((s) => s.split(' '));
const pastOf = new Map(), partOf = new Map(); for (const [b, d, k] of IRR) { pastOf.set(d, b); partOf.set(k, b); } partOf.set('borne', 'bear'); partOf.set('gotten', 'get'); pastOf.set('were', 'be');
const PL = new Map('men:man women:woman feet:foot teeth:tooth geese:goose mice:mouse lice:louse children:child oxen:ox wolves:wolf wives:wife lives:life knives:knife leaves:leaf thieves:thief halves:half loaves:loaf shelves:shelf selves:self calves:calf hooves:hoof scarves:scarf dice:die pence:penny people:person sheep:sheep deer:deer fish:fish police:police cattle:cattle'.split(' ').map((s) => s.split(':')));
const ALLPL = set('people police cattle folk scissors trousers pants clothes jeans thanks shorts tights goods remains outskirts odds amends riches');
const PRED = set('asleep alone afraid awake alive ablaze adrift afloat aglow ajar akin alight aloof aware ashamed ill well glad ready sorry able unable worth afoot agog amiss askew astir averse');
const MASSFILE = new Set([27, 12, 7, 26, 19]), TRANS = new Set([8, 9, 10, 11, 14, 15, 16, 17, 18, 19, 20, 21, 24, 25, 26, 30, 31, 34]);

/* words with a job rather than a meaning, each with its uses in full */
const CLOSED = {
  a: 'a', an: 'an', the: 't', my: 't', your: 't', our: 't', their: 't', its: 't', his: 't o:2', her: 't o', no: 't u:0.6 r:2', some: 't q:1', any: 't q:1.5',
  this: 'ts ss:0.2 o:0.4', that: 'ts ss:0.3 cs sw:0.4 o:0.8', each: 'ts q:1', every: 'ts', another: 'ts o:0.8', either: 'ts r:1 c:1', neither: 'ts:0.3 c:1', one: 'ts q:0.4', these: 'tp sp:0.4 o:0.6', those: 'tp sp:0.5 o:0.6', all: 'tp q:0.5 rd:0.6', both: 'tp o:0.8', few: 'tp j:0.8', many: 'tp', several: 'tp', such: 'tp:0.5 t:1',
  two: 'tp o:1', three: 'tp o:1', four: 'tp o:1', five: 'tp o:1', six: 'tp o:1', seven: 'tp o:1', eight: 'tp o:1', nine: 'tp o:1', ten: 'tp o:1', eleven: 'tp o:1', twelve: 'tp o:1', thirteen: 'tp o:1', twenty: 'tp o:1', thirty: 'tp o:1', forty: 'tp o:1', fifty: 'tp o:1', sixty: 'tp o:1', ninety: 'tp o:1', zero: 'tp o:1 n:0.5', hundred: 'tp:0.8 n:0.4',
  i: 's1', you: 'sp o', we: 'sp', they: 'sp', he: 'ss', she: 'ss', it: 'ss o', who: 'sw wh', whom: 'wh:0.5', me: 'o', him: 'o', us: 'o', them: 'o', thee: 'o:0.6', thou: 'sp:1.6', thy: 't:0.6', ye: 'sp:1.4 t:1.6', myself: 'o r:0.4', himself: 'o r:0.4', herself: 'o r:0.4', itself: 'o r:0.5', yourself: 'o r:0.5', themselves: 'o r:0.5', ourselves: 'o r:0.5', oneself: 'o:0.5', mine: 'o:0.3 n:0.8', yours: 'o:0.4', hers: 'o:0.5', ours: 'o:0.5', theirs: 'o:0.5',
  someone: 'q', somebody: 'q', everyone: 'q', everybody: 'q', nobody: 'q', anyone: 'q:0.2', anybody: 'q:0.2', something: 'q', anything: 'q', nothing: 'q', everything: 'q', none: 'q:0.2', others: 'p:0.2', else: 'r:0.6', much: 't:0.8 r:0.4', more: 'rd t:0.4 r:0.5 q:0.6', most: 'rd:0.2 t:0.6', less: 'rd:0.3 t:0.4 r:0.6', least: 'rd:0.8', enough: 'r:0.3 t:0.4', other: 'j:0.1', own: 'j:0.3 vt', same: 'j:0.3', only: 'r:0.2 j:0.3', first: 'j:0.1 r:0.3', last: 'j:0.1 vi r:0.4', next: 'j:0.2 r:0.3',
  am: 'b1', is: 'bs', was: 'bw', are: 'bp', were: 'bp', be: 'be', been: 'bn', being: 'bg:0.4 n:0.5', have: 'hp vt', has: 'hs zt', had: 'hd dt', having: 'gt:0.2', do: 'xp vt:0.2', does: 'xs zt:0.3', did: 'xd dt:0.2', done: 'k j:0.4', doing: 'gt',
  can: 'x n:1', will: 'x n:0.8', may: 'x', must: 'x', shall: 'x:0.2', would: 'x', should: 'x', could: 'x', might: 'x m:0.6', cannot: 'xn', dare: 'x:0.4 vt:0.3 n:1', ought: 'x:1.4', need: 'vt x:1 n:0.4', to: 'to i', not: 'nt',
  never: 'r', ever: 'r:0.2', always: 'r', often: 'r', soon: 'r', now: 'r', then: 'r cs:0.8', again: 'r', too: 'rd r', also: 'r:0.2', just: 'r j:1', still: 'r j:0.8 n:1.6', yet: 'r c:0.6', even: 'r j:0.8', so: 'rd r:0.2 cs:0.4', very: 'rd', quite: 'rd', rather: 'rd r:0.4', how: 'wh rd:0.6', as: 'i cs:0.4 rd:0.4', here: 'hr r:0.1', there: 'th r:0.1', home: 'm r:0.2', once: 'r cs:0.6', twice: 'r', almost: 'rd r', maybe: 'r', perhaps: 'r', ago: 'rp:1.2', today: 'r m:0.6', tonight: 'r m:0.6', tomorrow: 'r m:0.6', yesterday: 'r m:0.8', away: 'rp r', apart: 'rp r', aside: 'rp', back: 'rp n vt:1 j:0.8', forward: 'rp', together: 'r', alone: 'jp r:0.2', abroad: 'r', upstairs: 'r', indeed: 'r', instead: 'r', thus: 'r', hence: 'r:0.4', thence: 'r:1', hither: 'r:1', alas: 'u', please: 'u:0.2 vt',
  and: 'c', or: 'c', but: 'c', nor: 'c:0.4', if: 'cs', when: 'cs wh', while: 'cs n:0.8', because: 'cs', since: 'cs i:0.3', until: 'cs i:0.2', till: 'cs:0.4 i:0.4 n:0.8 vt:1', though: 'cs', although: 'cs', than: 'cn', unless: 'cs', lest: 'cs:0.8', whether: 'cs:0.4',
  what: 'wh', where: 'wh cs:0.3', why: 'wh', which: 'wh sw', whose: 't:0.8',
  in: 'i rp', on: 'i rp', at: 'i', of: 'of', for: 'i', by: 'i rp:1', from: 'i', with: 'i', into: 'i', onto: 'i', over: 'i rp', under: 'i rp:1', after: 'i cs:0.2', before: 'i cs:0.2 r:0.6', behind: 'i rp:0.6', above: 'i rp:0.8', below: 'i rp:0.8', near: 'i j:0.6 r:0.8', off: 'rp i:0.2', up: 'rp i:0.4', down: 'rp i:0.4 j:0.8 n:1.4', out: 'rp i:0.8', through: 'i rp:0.6', against: 'i', among: 'i', around: 'i rp', without: 'i', within: 'i', upon: 'i', per: 'i:0.8', like: 'i vt', beyond: 'i', beside: 'i', besides: 'i:0.5 r:0.4', between: 'i', beneath: 'i', across: 'i rp:0.6', along: 'i rp', about: 'i rp:0.8', during: 'i', inside: 'i rp:0.4 n:0.8', outside: 'i rp:0.4 n:0.8', toward: 'i', towards: 'i', amid: 'i', despite: 'i', via: 'i:0.4', past: 'i m:0.2 j:0.3', except: 'i', plus: 'c n:0.8',
  oh: 'u', ah: 'u', hi: 'u', eh: 'u:0.4', ha: 'u', hey: 'u', ho: 'u:0.6', hello: 'u', yes: 'u', ugh: 'u:0.2', wow: 'u', ow: 'u:0.5', hm: 'u:1', uh: 'u:0.8', um: 'u:0.8', yo: 'u:1', o: 'u:1', amen: 'u:0.4', bye: 'u:0.3', goodbye: 'u:0.2 n:0.6', yeah: 'u:0.3', okay: 'u:0.3 j:0.4', aha: 'u:0.4', hooray: 'u:0.4', hurrah: 'u:0.5', lo: 'u:1.6', ta: 'u:2', la: 'n:3', ma: 'n:0.8', pa: 'n:0.8', mum: 'n', mom: 'n', dad: 'n', em: 'n:3', mu: 'n:3', re: 'i:3', id: 'n:1.2', ad: 'n:0.4', pi: 'n:1', ex: 'n:0.8', ax: 'n:0.4 vt:1', men: 'p', man: 'n:-0.3 m vt:2', god: 'm:0.1 n', heaven: 'm', hell: 'm', ok: 'u',
};
/* written with an apostrophe; the letters are what counts */
const SHORT = { "i'm": 'im', "you're": 'pb', "we're": 'pb', "they're": 'pb', "he's": 'sb', "she's": 'sb', "it's": 'sb', "that's": 'sb:0.1', "there's": 'thb', "here's": 'thb', "what's": 'whb', "who's": 'whb', "where's": 'whb', "how's": 'whb:0.4', "let's": 'lt', "i'll": 'sx', "you'll": 'sx', "we'll": 'sx', "they'll": 'sx', "he'll": 'sx', "she'll": 'sx', "it'll": 'sx:0.6', "i'd": 'sx', "you'd": 'sx:0.2', "he'd": 'sx:0.2', "she'd": 'sx:0.2', "we'd": 'sx:0.2', "they'd": 'sx:0.2', "i've": 'sh', "you've": 'sh', "we've": 'sh', "they've": 'sh', "don't": 'xpn', "doesn't": 'xsn', "didn't": 'xn', "can't": 'xn', "won't": 'xn', "couldn't": 'xn', "wouldn't": 'xn', "shouldn't": 'xn', "mustn't": 'xn:0.6', "isn't": 'bsn', "wasn't": 'bsn', "aren't": 'bpn', "weren't": 'bpn', "ain't": 'bsn:0.6 bpn:0.6', "hasn't": 'hs', "haven't": 'hp', "hadn't": 'hd', "o'clock": 'r:1', "ma'am": 'u:0.4', "y'all": 'sp:1.4', "'tis": 'sb:1' };
const parse = (s) => s.split(' ').map((x) => { const [t, c] = x.split(':'); if (!(t in TAGS)) throw new Error('no tag ' + t); return [t, +(c ?? 0)]; });

const frameShare = (w) => { const l = lemma.v.get(w); if (!l) return [0, 0]; let t = 0, i = 0; l.forEach((id, k) => { const u = (bySense.get(w + ' v ' + (k + 1)) ?? 0) + 0.4 / (k + 1); const f = frames.get(id) ?? []; const a = f.some((x) => TRANS.has(x)), b = f.some((x) => !TRANS.has(x)); t += a ? (b ? u * 0.7 : u) : 0; i += b ? (a ? u * 0.7 : u) : 0; }); const s = t + i || 1; return [t / s, i / s]; };
const countable = (w) => { const has = (x) => level.has(x) && level.get(x) <= 50; return has(w + 's') || has(w + 'es') || (w.endsWith('y') && has(w.slice(0, -1) + 'ies')) || [...PL].some(([p, s]) => s === w && has(p)); };
const nounTag = (w) => { const l = lemma.n.get(w); if (!l) return ['n']; const f = file.n.get(l[0]); const c = countable(w); if (!c) return ['m']; return MASSFILE.has(f) ? ['m', 'n'] : ['n']; };
const cost = (r) => (r >= 0.35 ? 0 : r >= 0.16 ? 0.5 : r >= 0.06 ? 1.2 : r >= 0.02 ? 2.2 : 3.2);
const stem = (w, k, ...l) => l.find((x) => x && x.length > 1 && lemma[k].has(x));
const undo = (w, n) => { const s = w.slice(0, -n), dbl = s.length > 3 && s.at(-1) === s.at(-2) && !/[aeiou]/.test(s.at(-1)) ? s.slice(0, -1) : '', y = s.endsWith('i') ? s.slice(0, -1) + 'y' : ''; const e = s + 'e'; return dbl ? [s, dbl, e] : /[^aeiou][aeiou][bcdgklmnprstvz]$/.test(s) && !/(er|en|on|et|it|or|op)$/.test(s) ? [e, s, y] : [s, e, y].sort((a, b) => (lemma.v.has(b) ? share(b, 'v') : -1) - (lemma.v.has(a) ? share(a, 'v') : -1)); };
function uses(w) {
  if (Object.hasOwn(CLOSED, w)) return parse(CLOSED[w]);
  const out = new Map(), put = (t, c) => { if (!out.has(t) || out.get(t) > c) out.set(t, Math.round(c * 20) / 20); };
  const cand = []; // [weight, tags]
  const sh = { n: share(w, 'n'), v: share(w, 'v'), a: share(w, 'a'), r: share(w, 'r') };
  if (sh.n) cand.push([sh.n, ALLPL.has(w) ? ['p'] : PL.get(w) === w ? ['p', 'n'] : nounTag(w)]);
  const verb = (b, t, i, s, more = []) => { const [x, y] = frameShare(b); cand.push([s, [[t, cost(x)], [i, cost(y)], ...more]]); };
  if (sh.v) verb(w, 'vt', 'vi', sh.v);
  if (sh.a) cand.push([sh.a, PRED.has(w) ? ['jp'] : ['j']]);
  if (sh.r) cand.push([sh.r, ['r']]);
  let from = null; const back = (k, r) => { if (!from) from = [k, r]; };
  const part = (b, s) => { const [x, y] = frameShare(b); return [['k', 0], ...(s ? [['j', 0.45 + cost(x) * 0.3]] : [])]; };
  if (partOf.has(w)) { const b = partOf.get(w); cand.push([share(b, 'v') * 0.5, part(b, true)]); back('v', b); }
  if (pastOf.has(w)) { const b = pastOf.get(w); verb(b, 'dt', 'di', share(b, 'v') * 0.6); back('v', b); }
  if (PL.has(w) && PL.get(w) !== w) { cand.push([share(PL.get(w), 'n'), ['p']]); back('n', PL.get(w)); }
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
    const l = [w.slice(0, -1), w.endsWith('es') ? w.slice(0, -2) : '', w.endsWith('ies') ? w.slice(0, -3) + 'y' : '', w.endsWith('ves') ? w.slice(0, -3) + 'f' : ''], n = stem(w, 'n', ...l), v = stem(w, 'v', ...l);
    if (n) { cand.push([share(n, 'n'), ['p']]); back('n', n); } if (v) { verb(v, 'zt', 'zi', share(v, 'v') * (n ? 0.7 : 1)); if (!n || share(v, 'v') > share(n, 'n')) from = ['v', v]; }
  }
  if (w.length > 4 && w.endsWith('ed')) { const v = stem(w, 'v', ...undo(w, 2)); if (v) { verb(v, 'dt', 'di', share(v, 'v')); cand.push([share(v, 'v'), part(v, true)]); back('v', v); } }
  if (w.length > 4 && w.endsWith('ing')) { const v = stem(w, 'v', ...undo(w, 3)); if (v) { verb(v, 'gt', 'gi', share(v, 'v')); back('v', v); } }
  if (w.endsWith('er') && w.length > 4) { const u = undo(w, 2), a = stem(w, 'a', ...u), v = stem(w, 'v', ...u, w.slice(0, -1)); if (a && !sh.n) { cand.push([share(a, 'a'), ['jr']]); back('a', a); } else if (v && !sh.n && !sh.a) { cand.push([1, ['n']]); back('v', v); } }
  if (w.endsWith('ers') && w.length > 5 && !cand.length) { const v = stem(w, 'v', ...undo(w.slice(0, -1), 2)); if (v) { cand.push([1, ['p']]); back('v', v); } }
  if (w.endsWith('est') && w.length > 5) { const a = stem(w, 'a', ...undo(w, 3)); if (a) { cand.push([share(a, 'a'), ['js']]); back('a', a); } }
  if (w.endsWith('ly') && !sh.r && !sh.a) { const a = stem(w, 'a', w.slice(0, -2), w.endsWith('ily') ? w.slice(0, -3) + 'y' : '', w.slice(0, -1) + 'e'); if (a) { cand.push([share(a, 'a'), ['r']]); back('a', a); } }
  if (w.endsWith('ness') && !cand.length) cand.push([1, ['m']]);
  if (w.endsWith('ish') && !cand.length) cand.push([1, ['j']]);
  if (/^(un|in|non|re|out|over)/.test(w) && !cand.length) for (const [k, t] of [['a', ['j']], ['v', ['vt']], ['n', ['n']]]) { const r = stem(w, k, w.replace(/^(un|in|non|re|out|over)/, '')); if (r) { cand.push([1, t]); back(k, r); break; } }
  const all = cand.reduce((s, [x]) => s + x, 0) || 1;
  for (const [x, tags] of cand) { const c = cost(x / all); if (c > 3) continue; for (const t of tags) Array.isArray(t) ? t[1] < 3 && put(t[0], c + t[1]) : put(t, c); }
  if (!out.size) { put(w.endsWith('s') && !w.endsWith('ss') ? 'p' : 'n', 1.4); out.unknown = true; }
  const min = Math.min(...out.values()); const list = [...out].map(([t, c]) => [t, Math.round((c - min + (out.unknown ? 1.4 : 0)) * 20) / 20]).filter(([, c]) => c < 3);
  list.from = from; return list;
}


/* ---- the dictionary's words, each with a price ---- */
const DICT = at('../../apps/web/public/dict/'), manifest = JSON.parse(read(new URL('manifest.json', DICT))), dict = decodeDict(new Uint8Array(readFileSync(new URL(manifest.files.full.name, DICT)))), terms = decodeClasses(new Uint8Array(readFileSync(new URL(manifest.files.classes.name, DICT))));
const contraction = new Map(); for (const [s, t] of Object.entries(SHORT)) contraction.set(s.replace(/[^a-z]/g, ''), t);
const formOnly = new Set(dict.forms.filter((f) => f.shown).map((f) => f.letters));
const leftOut = new Set(JSON.parse(readFileSync(at('left-out.json'), 'utf8')));
/* the parts of speech the dictionary has for a word, for the ones WordNet and SCOWL say nothing of: the bits are in wordOrder.ts */
const BITS = ['t', 'o', 'i', 'c', 'j', 'r', 'n', 'vt', 'u'];
const STEP = { 10: 0, 20: 0.8, 35: 1.9, 40: 2.8, 50: 3.6, 55: 4.5, 60: 5.3, 70: 6.4 }, useIndex = new Map(), usesList = [];
const useId = (l) => { const k = JSON.stringify(l.map(([t, c]) => [TAGS[t], c])); if (!useIndex.has(k)) { useIndex.set(k, usesList.length); usesList.push(JSON.parse(k)); } return useIndex.get(k); };
const n = dict.words.length + terms.length, way = new Uint16Array(n), price = new Uint8Array(n), heard = (i) => (dict.zipf[i] ? dict.zipf[i] / 24 - 1 : 0);
dict.words.forEach((w, i) => {
  const z = heard(i), short = formOnly.has(w) ? contraction.get(w) : undefined, l = level.get(w); let p, u;
  if (short) { u = parse(short); p = w === 'im' ? 0.1 : w === 'dont' ? 0.2 : /^(aint|oclock|maam|yall|tis|itll|mustnt|hows)$/.test(w) ? 2 : 0.6; }
  else {
    u = uses(w);
    if (u.unknown || (!l && !Object.hasOwn(CLOSED, w))) { const bits = dict.pos[2 * i] | (dict.pos[2 * i + 1] << 8), from = BITS.flatMap((t, b) => (bits >> b & 1 ? [[t === 'n' && w.endsWith('s') && !w.endsWith('ss') ? 'p' : t, 0.6]] : [])); if (u.unknown && from.length) u = from; }
    const said = Math.max(0, 5.2 - z) * 1.15, listed = l === undefined ? 8.6 : STEP[l] + 1.4 - Math.min(0.9, 0.11 * Math.log2(1 + (seen.get(w) ?? 0)));
    p = Object.hasOwn(CLOSED, w) && (l ?? 70) <= 35 ? Math.min(0.4, listed) : l === undefined ? Math.max(6.5, listed - Math.min(1.5, z * 0.3)) : 0.55 * listed + 0.45 * Math.min(said, listed + 2.5);
    if (w.length === 1 && !'aio'.includes(w)) p = 11; if (w === 'o') p = 5;
    if (w.length === 2 && !TWO.has(w)) p = 10; if (NOT.has(w) && w !== 'die') p = Math.max(p, 8);
  }
  if (leftOut.has(hash(w))) p = 12.7;
  way[i] = useId(u); price[i] = Math.max(0, Math.min(255, Math.round(p * 20)));
});
terms.forEach((t, k) => { const i = dict.words.length + k, name = t.bits & 64; way[i] = useId(name ? [['m', 0.2]] : [['n', 0.6], ['r', 1.2], ['u', 1]]); price[i] = name ? 60 : 50; });
let head = JSON.stringify({ uses: usesList }); while (Buffer.byteLength(head) % 4) head += ' ';
const first = Buffer.alloc(16); first.write('ARSMREAD'); first.writeUInt32LE(n, 8); first.writeUInt32LE(Buffer.byteLength(head), 12);
const out = Buffer.concat([first, Buffer.from(head), Buffer.from(way.buffer), Buffer.from(price.buffer)]), sha = createHash('sha256').update(out).digest('hex'), name = `reading.${sha.slice(0, 12)}.bin`;
for (const f of readdirSync(DICT)) if (f.startsWith('reading.')) rmSync(new URL(f, DICT));
const br = brotliCompressSync(out, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: out.length } });
writeFileSync(new URL(name, DICT), out); writeFileSync(new URL(name + '.br', DICT), br);
manifest.files.reading = { name, bytes: out.length, brotliBytes: br.length, sha256: sha };
writeFileSync(new URL('manifest.json', DICT), JSON.stringify(manifest, null, 2) + '\n');
console.log(n, 'rows,', usesList.length, 'ways of use,', out.length, 'bytes,', br.length, 'compressed');
