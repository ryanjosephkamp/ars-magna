/**
 * Where the anagrams people already know come in the list: this engine's, or with `old` the one it replaces.
 *
 *   node --experimental-strip-types test/classics.mjs [old] [part of a text]
 *
 * W='{"read":1.4}' tries other weights. Weights are chosen on the odd lines alone; the even ones only check them.
 */
import { readFileSync } from 'node:fs';
import { old, artifact } from './oracle/old.mjs';
import { Magna, question, finish, WEIGH } from '../packages/engine/src/magna.ts';

const before = process.argv[2] === 'old';
const only = process.argv[before ? 3 : 2];
const key = (s) => s.split(' ').map((w) => [...w].sort().join('')).sort().join(' ');
const m = before ? null : await Magna.load(readFileSync(new URL('../packages/engine/src/magna.wasm', import.meta.url)), artifact('full'), artifact('tiers'), artifact('classes'), artifact('reading'));
const o = before ? await old() : null;
const w = { ...WEIGH, ...JSON.parse(process.env.W ?? '{}') };
m?.weigh(w);
const sides = [0, 1].map(() => ({ n: 0, ten: 0, fifty: 0, more: 0, logs: 0, ms: 0, worst: 0 }));
readFileSync(new URL('classics.txt', import.meta.url), 'utf8').trim().split('\n').forEach((line, i) => {
  const [text, known] = line.split(' = ');
  if (only && !text.includes(only)) return;
  const start = performance.now();
  let rows;
  if (o) {
    o.begin(text, 'standard', [], [], 1, 64, [], [], 5e6);
    const r = o.collect(400);
    rows = r.rows.split('\n');
    r.free();
  } else {
    const q = question(m, { text, tier: 'standard', kinds: 0, min: 1, max: 0, include: [], exclude: [] });
    rows = finish(q.best(400, w)).map((b) => b.ids.map((id) => q.word(id)).join(' '));
  }
  const ms = performance.now() - start;
  const at = rows.findIndex((r) => key(r) === key(known));
  const s = sides[i % 2];
  s.n++; s.ms += ms; s.worst = Math.max(s.worst, ms); s.logs += Math.log2(at < 0 ? 800 : at + 1);
  if (at >= 0) { if (at < 10) s.ten++; if (at < 50) s.fifty++; s.more++; }
  if (!process.env.QUIET) console.log((at < 0 ? '-' : String(at + 1)).padStart(4), text, '=', known, only ? '\n      ' + rows.slice(0, 12).join(' | ') : '');
});
for (const [name, s] of [['chosen on', sides[0]], ['held out ', sides[1]]]) {
  if (s.n) console.log(`${name} ${s.n}: ${s.ten} in the first 10, ${s.fifty} in the first 50, ${s.more} in the first 400; typical place ${(2 ** (s.logs / s.n)).toFixed(1)}; ${(s.ms / s.n).toFixed(0)} ms each, ${s.worst.toFixed(0)} at most`);
}
