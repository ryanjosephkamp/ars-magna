/**
 * The engine against the one it replaces, question by question at random: the same count, the same answers, each
 * with one place in the list, and the same characters left unused. `test/oracle` holds the older engine as the live site serves it.
 *
 *   node --experimental-strip-types test/engine.mjs [seed] [questions]
 */
import { readFileSync } from 'node:fs';
import { old, artifact } from './oracle/old.mjs';
import { Magna, question, finish } from '../packages/engine/src/magna.ts';
import { CLASSES } from '../packages/engine/src/protocol.ts';

let s = Number(process.argv[2] ?? 1) >>> 0 || 1;
const many = Number(process.argv[3] ?? 300);
const rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 2 ** 32);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const o = await old();
const m = await Magna.load(readFileSync(new URL('../packages/engine/src/magna.wasm', import.meta.url)), artifact('full'), artifact('tiers'), artifact('classes'), artifact('reading'));
const known = [];
for (let i = 0; i < m.book.words; i++) if (m.book.tier[i] === 0 && m.book.zipf[i] > 90) known.push(m.word(i));
const terms = [];
for (let i = 0; i < m.book.size; i++) if (m.book.kind[i]) terms.push(m.word(i));

let bad = 0, places = 0, skipped = 0, refused = 0;
let slowOld = 0, slowNew = 0;
for (let n = 0; n < many; n++) {
  const words = Array.from({ length: 1 + Math.floor(rnd() * 3.4) }, () => (rnd() < 0.15 ? pick(terms) : pick(known)));
  if (rnd() < 0.15) words.push(String(Math.floor(rnd() * 2000)));
  let text = words.join(' ');
  if (text.replaceAll(' ', '').length > 24) text = text.slice(0, 22).trim();
  const tier = pick(['common', 'standard', 'standard', 'full', 'extended']);
  const classes = rnd() < 0.4 ? CLASSES.filter((c) => c !== 'leet' && rnd() < 0.35) : [];
  const min = pick([1, 2, 2, 2, 3, 4]);
  const max = rnd() < 0.35 ? 1 + Math.floor(rnd() * 5) : 64;
  const letters = text.replaceAll(' ', '');
  const inside = (w) => { const have = [...letters]; return [...w].every((c) => { const i = have.indexOf(c); if (i < 0) return false; have.splice(i, 1); return true; }); };
  let include = [], exclude = [];
  if (rnd() < 0.3) { for (let t = 0; t < 4000; t++) { const w = pick(known); if (inside(w)) { include = [w]; break; } } }
  if (rnd() < 0.3) { for (let t = 0; t < 4000 && exclude.length < 3; t++) { const w = pick(known); if (inside(w) && !include.includes(w)) exclude.push(w); } }
  const kinds = CLASSES.reduce((b, c, i) => b | (classes.includes(c) ? 1 << i : 0), 0);
  const label = JSON.stringify({ text, tier, classes, min, max, include, exclude });
  let a, b, q;
  let t = performance.now();
  let was;
  try { o.begin(text, tier, classes, [], min, max, include, exclude, 1e7); was = o.count(1e7); a = { unused: o.unused, left: o.textLeftOut }; } catch (e) { was = 'error ' + e.message; }
  slowOld += performance.now() - t;
  t = performance.now();
  try {
    q = question(m, { text, tier, kinds, min, max: max >= 64 ? 0 : max, include, exclude });
    const c = finish(q.counting(2e10, 6e7));
    b = c.kind === 'exact' ? String(c.n) : c.kind;
  } catch (e) { b = 'error ' + e.message; }
  slowNew += performance.now() - t;
  if (String(was).startsWith('error') || String(b).startsWith('error')) {
    if (String(was).replace(/"/g, '') !== String(b).replace(/"/g, '')) { bad++; console.log('REFUSED', label, was, '|', b); } else refused++;
    continue;
  }
  if (was.startsWith('>')) { skipped++; continue; }
  if (was !== b) { bad++; console.log('COUNT', label, 'old', was, 'new', b); continue; }
  if (a.unused !== q.unused() || a.left !== q.ownDropped && was !== '0') { bad++; console.log('NOTES', label, a, q.unused(), q.ownDropped, was); }
  const total = BigInt(was);
  const say = (ids) => ids.map((i) => m.word(i)).sort().join(' ');
  if (total > 0n && total <= 4000n) {
    // Few enough to look at every one.
    const r = o.collect(5000);
    const x = new Set(r.rows.split('\n').map((w) => w.split(' ').sort().join(' ')));
    r.free();
    const mine = q.rows(0n, 5000).map(say);
    places += mine.length;
    if (mine.length !== x.size || new Set(mine).size !== mine.length || mine.some((w) => !x.has(w))) { bad++; console.log('ANSWERS', label, x.size, mine.length, mine.filter((w) => !x.has(w)).slice(0, 3)); continue; }
  }
  const at = total === 0n ? [] : [0n, total - 1n, ...Array.from({ length: 4 }, () => BigInt(Math.floor(rnd() * Number(total))))].filter((v) => v < total);
  for (const p of at) {
    places++;
    // Every answer comes back from its own place, the next one follows it, and the older engine's answers all have one.
    const [mine, next] = q.rows(p, 2);
    const back = mine && q.placeOf(mine);
    if (back !== p) { bad++; console.log('BACK', label, String(p), 'came back as', String(back), mine && say(mine)); break; }
    if (next && q.placeOf(next) !== p + 1n) { bad++; console.log('NEXT', label, String(p)); break; }
    const r = o.nth(String(p));
    const ids = r.rows.split(' ').map((w) => (m.find(w) < 0 || !m.inScope(m.find(w), tier, kinds) ? m.book.size + q.numerals.indexOf(w) : m.find(w)));
    r.free();
    const place = q.placeOf(ids);
    if (place === null || place >= total || say(q.rows(place, 1)[0]) !== say(ids)) { bad++; console.log('PLACE', label, say(ids), String(place)); break; }
  }
  if (bad > 12) break;
}
console.log(`${many} questions, ${places} places, ${refused} refused by both, ${skipped} the older engine could not finish; ${bad} differences. Older ${slowOld.toFixed(0)} ms, newer ${slowNew.toFixed(0)} ms.`);
process.exit(bad ? 1 : 0);
