/**
 * Hides a message in which anagrams of a text are sent. The engine files every anagram of a line under a number,
 * exactly; the message is a number too; so the lines sent are the anagrams with those numbers. Their letters are the
 * text's letters and say nothing. Which of the anagrams they are says everything.
 *
 * The letters alone decide the numbering, so the lines are all the reader needs, with the words of each in any order.
 */
import { finish, question, type Magna, type Question } from '@ars-magna/engine/magna';

import { fromNumber, keyFrom, lexicon, sayable, shuffle, toNumber, type Key, type Lexicon } from './code.ts';

/** Every word people know, two letters and up. */
const TIER = 'common';
const SHORTEST = 2;
/**
 * How many anagrams of a line can say the same part of a message, so that the one that reads best is sent. A short
 * message leaves room for many and a long one for few. The reader tries each in turn, and the check says which it was.
 */
const WAYS = [2048n, 256n, 32n, 4n, 1n];
/** About how many anagrams of each line are read, and the most numbers that say the same thing. */
const [READ, TRIES] = [6000, 32];
/** The most letters in a line, and the fewest worth sending. */
const [LONG, SHORT] = [34, 12];
const [WORK, POINTS] = [6e9, 2e7];

export type Line = { readonly words: readonly string[]; readonly place: bigint; readonly count: bigint };
export type Refusal =
  | { readonly why: 'message' | 'letters' | 'long' | 'nothing' }
  | { readonly why: 'room'; readonly share: number }
  | { readonly why: 'word'; readonly word: string };
export type Sealed = { readonly lines: readonly Line[]; /** How much of the text's room the message took, from 0 to 1. */ readonly share: number };
export type Opened = { readonly message: readonly string[]; readonly lines: readonly Line[] };

export const refused = <T extends object>(x: T | Refusal): x is Refusal => 'why' in x;

const lettersOf = (text: string): string =>
  [...text.toLowerCase().normalize('NFD')].filter((c) => c >= 'a' && c <= 'z').sort().join('');

/** A text as lines of a length that can be counted: its own lines, and long ones broken evenly between words. */
export function linesOf(text: string): string[] {
  return text.split(/\n+/).flatMap((line) => {
    const words = line.trim().split(/\s+/).filter(Boolean);
    const long = lettersOf(line).length;
    if (long === 0) return [];
    const parts = Math.ceil(long / LONG);
    const out: string[][] = [[]];
    let at = 0;
    for (const word of words) {
      const n = lettersOf(word).length;
      if (at > 0 && at + n / 2 > (long / parts) * out.length && out.length < parts) out.push([]);
      out.at(-1)!.push(word);
      at += n;
    }
    return out.map((l) => l.join(' '));
  });
}

const partsOf = (counts: readonly bigint[], ways: bigint) => counts.map((n) => (n > ways ? n / ways : 1n));
const product = (ns: readonly bigint[]) => ns.reduce((a, b) => a * b, 1n);
const bits = (n: bigint) => (n > 0n ? n.toString(2).length : 0);

export class Sealer {
  readonly #m: Magna;
  readonly #lex: Lexicon;
  #counts = new Map<string, bigint | null>();

  constructor(m: Magna) {
    this.#m = m;
    const { book } = m;
    const ids: number[] = [];
    for (let id = 0; id < book.size; id++) if (book.kind[id] === 0 && book.zipf[id]! > 0) ids.push(id);
    ids.sort((a, b) => book.zipf[b]! - book.zipf[a]! || a - b);
    this.#lex = lexicon(ids.map((id) => m.word(id)));
  }

  /** Every anagram of a set of letters, counted and filed; null when there are too many or none. */
  #file(letters: string): { q: Question; n: bigint } | null {
    if (this.#counts.get(letters) === null) return null;
    const q = question(this.#m, { text: letters, tier: TIER, kinds: 0, min: SHORTEST, max: 0, include: [], exclude: [] });
    const count = finish(q.counting(WORK, POINTS));
    const n = count.kind === 'exact' && count.n > 0n && q.file() ? count.n : null;
    this.#counts.set(letters, n);
    return n === null ? null : { q, n };
  }

  #counted(letters: string): bigint | null {
    const kept = this.#counts.get(letters);
    return kept !== undefined ? kept : (this.#file(letters)?.n ?? null);
  }

  /** The room each line has, or why the text cannot be used. */
  #room(lines: readonly string[]): { letters: string[]; counts: bigint[] } | Refusal {
    const letters = lines.map(lettersOf);
    if (letters.length === 0 || letters.join('').length < SHORT) return { why: 'letters' };
    const counts: bigint[] = [];
    for (const l of letters) {
      const n = l.length > 60 ? null : this.#counted(l);
      if (n === null) return { why: l.length > LONG ? 'long' : 'letters' };
      counts.push(n);
    }
    return { letters, counts };
  }

  async seal(text: string, message: string, passphrase: string): Promise<Sealed | Refusal> {
    const lines = linesOf(text);
    const room = this.#room(lines);
    if (refused(room)) return room;
    const { letters, counts } = room;
    const key = await keyFrom(passphrase, letters.join(' '));
    const least = toNumber(this.#lex, key, message);
    if (least === null) return { why: 'message' };
    const share = bits(least) / Math.max(1, bits(product(counts)));
    const level = WAYS.findIndex((ways) => least < product(partsOf(counts, ways)));
    if (level < 0) return { why: 'room', share };
    const parts = partsOf(counts, WAYS[level]!);
    const all = product(parts);
    const values: bigint[] = [];
    const tries = Math.min(TRIES, Math.ceil(READ / Number(WAYS[level]!)));
    for (let spare = 0n; spare < tries; spare++) {
      const value = toNumber(this.#lex, key, message, spare)!;
      if (value >= all) break;
      values.push(value);
    }
    const typed = new Set(text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3));
    const costs = values.map(() => 0);
    /** For each way of saying it, the best anagram of each line so far. */
    const said = values.map((): Line[] => []);
    let below = 1n;
    letters.forEach((l, i) => {
      const { q, n } = this.#file(l)!;
      const { there } = shuffle(key, n);
      const seen = new Map<bigint, { line: Line; cost: number }>();
      values.forEach((value, v) => {
        const part = (value / below) % parts[i]!;
        let best = seen.get(part);
        for (let way = part; !best || way < n; way += parts[i]!) {
          if (best && seen.has(part)) break;
          const place = there(way);
          const read = q.reading(q.rows(place, 1)[0]!);
          const cost = read.cost + 2 * read.ids.filter((id) => typed.has(this.#m.word(id))).length;
          if (!best || cost < best.cost) best = { line: { words: read.ids.map((id) => this.#m.word(id)), place, count: n }, cost };
        }
        seen.set(part, best);
        said[v]!.push(best.line);
        costs[v]! += best.cost;
      });
      below *= parts[i]!;
    });
    // A reader who tries the wider spacings first must not find something else there.
    const meant = sayable(this.#lex, message);
    const order = costs.map((_, v) => v).sort((a, b) => costs[a]! - costs[b]!);
    const v = order.find((k) => this.#read(key, said[k]!.map((l) => shuffle(key, l.count).back(l.place)), counts)?.join(' ') === meant);
    return v === undefined ? { why: 'message' } : { lines: said[v]!, share };
  }

  /** What the lines say, each given as its number among the ways to say its part. */
  #read(key: Key, ways: readonly bigint[], counts: readonly bigint[]): string[] | null {
    for (const wide of WAYS) {
      const parts = partsOf(counts, wide);
      let value = 0n;
      for (let i = ways.length - 1; i >= 0; i--) value = value * parts[i]! + (ways[i]! % parts[i]!);
      const said = fromNumber(this.#lex, key, value);
      if (said) return said;
    }
    return null;
  }

  async open(text: string, passphrase: string): Promise<Opened | Refusal> {
    const lines = text.split(/\s*[\n/|]+\s*/).filter((l) => lettersOf(l).length > 0);
    const room = this.#room(lines);
    if (refused(room)) return room;
    const { letters, counts } = room;
    const key = await keyFrom(passphrase, letters.join(' '));
    const found: Line[] = [];
    const ways: bigint[] = [];
    for (const [i, line] of lines.entries()) {
      const words = line.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').split(/[^a-z]+/).filter(Boolean);
      const ids = words.map((word) => this.#m.find(word));
      const odd = words.find((word, k) => ids[k]! < 0 || word.length < SHORTEST || !this.#m.inScope(ids[k]!, TIER, 0));
      if (odd) return { why: 'word', word: odd };
      const place = this.#file(letters[i]!)!.q.placeOf(ids);
      if (place === null) return { why: 'nothing' };
      found.push({ words, place, count: counts[i]! });
      ways.push(shuffle(key, counts[i]!).back(place));
    }
    const message = this.#read(key, ways, counts);
    return message ? { message, lines: found } : { why: 'nothing' };
  }
}
