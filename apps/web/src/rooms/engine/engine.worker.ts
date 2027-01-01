/// <reference lib="webworker" />
import { loadMagna, readForms } from '@ars-magna/engine/core';
import { finish, question, WEIGH, type Magna, type Question } from '@ars-magna/engine/magna';

import { displayWord, formsFrom, NO_FORMS } from '../../lib/forms.ts';
import { FITS, MANY, RARER, type Answer, type Job, type Reply, type Rung } from './protocol.ts';

let loading: Promise<Magna> | null = null;
let forms = NO_FORMS;
const open = () => (loading ??= loadMagna('/dict').then((r) => { forms = formsFrom(readForms(r.dict)); return r.engine; }));
/** A word as people write it. */
const say = (word: string) => displayWord(forms, word);

let held: { text: string; q: Question } | null = null;
function asked(m: Magna, text: string): Question {
  if (held?.text !== text) held = { text, q: question(m, { text, tier: 'standard', kinds: 0, min: 2, max: 0, include: [], exclude: [] }) };
  return held.q;
}
/** How much work a count may be. More than this is about what a phone does in a few seconds. */
const WORK = 2e10;
const POINTS = 1.5e7;
function counted(q: Question) {
  return q.count && q.held ? q.count : finish(q.counting(WORK, POINTS));
}

function why(m: Magna, letters: string): { why: Uint8Array; out: number[] } {
  const { text, off, tier, alpha, words } = m.book;
  const has = new Uint8Array(64);
  for (const c of letters) has[c.charCodeAt(0) - 97]!++;
  const left = new Uint8Array(64);
  const reasons = new Uint8Array(words);
  const out = new Array<number>(29).fill(0);
  for (let i = 0; i < words; i++) {
    const w = alpha[i]!;
    const [a, b] = [off[w]!, off[w + 1]!];
    let reason = FITS;
    // A letter the text has none of puts a word out before anything else does; the first one from A to Z is the reason given.
    for (let p = a; p < b; p++) if (!has[text[p]!] && text[p]! < reason) reason = Math.min(reason, text[p]!);
    if (reason === FITS) {
      left.set(has);
      for (let p = a; p < b; p++) if (left[text[p]!]!-- === 0) { reason = MANY; break; }
    }
    if (reason === FITS && (tier[w]! > 1 || b - a < 2)) reason = RARER;
    reasons[i] = reason;
    out[reason]!++;
  }
  return { why: reasons, out };
}

function way(q: Question, at: bigint): { rungs: Rung[]; words: string[] } {
  const rungs: Rung[] = [];
  const path: number[] = [];
  for (let level = q.under(path); level && level.length > 0; level = q.under(path)) {
    const chosen = level.findIndex((w) => at >= w.at && at < w.at + w.ways);
    if (chosen < 0) break;
    const first = level[0]!.at;
    const all = level.reduce((s, w) => s + w.ways, 0n);
    const part = (n: bigint) => Number(((n - first) * 1_000_000_000n) / all) / 1e9;
    rungs.push({ steps: level.map((w) => ({ word: say(q.word(w.id)), from: part(w.at), to: part(w.at + w.ways) })), chosen, ways: String(all) });
    path.push(level[chosen]!.id);
  }
  return { rungs, words: q.order(path).map((id) => say(q.word(id))) };
}

async function answer(job: Job): Promise<Answer> {
  const m = await open();
  if (job.k === 'word') return { k: 'word', word: say(m.word(m.book.alpha[job.at]!)) };
  const q = asked(m, job.text);
  if (job.k === 'read') {
    const letters = job.text.replace(/ /g, '');
    const { why: reasons, out } = why(m, letters);
    // Counted from nothing, so the time is the whole of it.
    held = null;
    const started = performance.now();
    const fresh = asked(m, job.text);
    const n = finish(fresh.counting(WORK, POINTS));
    const ms = performance.now() - started;
    const words = fresh.fitting().sort((a, b) => a.price - b.price).map((w) => fresh.word(w.id));
    return { k: 'read', letters, why: reasons, out, words, total: n.kind === 'exact' ? String(n.n) : null, own: fresh.ownDropped, about: n.kind === 'about' ? n.log10 : null, ms };
  }
  if (job.k === 'best') {
    const started = performance.now();
    const best = finish(q.best(8, WEIGH, () => performance.now() - started > 2500));
    return { k: 'best', ms: performance.now() - started, best: best.map((b) => ({ words: b.ids.map((id) => say(q.word(id))), rare: Math.max(0, b.cost - WEIGH.read * b.read), odd: Math.max(0, WEIGH.read * b.read) })) };
  }
  if (counted(q).kind !== 'exact') return { k: 'way', rungs: [], words: [] };
  return { k: 'way', ...way(q, BigInt(job.at)) };
}

self.onmessage = async ({ data: { id, job } }: MessageEvent<{ id: number; job: Job }>) => {
  let reply: Reply;
  try {
    reply = { id, answer: await answer(job) };
  } catch (error) {
    loading = null;
    held = null;
    reply = { id, failed: error instanceof Error ? error.message : 'the engine stopped' };
  }
  self.postMessage(reply);
};
