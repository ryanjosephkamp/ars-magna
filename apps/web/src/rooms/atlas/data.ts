/**
 * The atlas in the page's memory: the checked words, their sets of letters, and which sets make up which.
 *
 * Only the pairs of sets are downloaded. The words, the counts, and the steps of a letter are worked out here, by the
 * same rules as the dataset, so a list made on this page is the list the dataset gives.
 */
import { foldChar } from '@ars-magna/engine/fold';
import { question, type Magna, type Question } from '@ars-magna/engine/magna';

import type { Chain, Clue, Column, Found, Kin, List, Spec, Summary } from './protocol.ts';

type Said = { first: number; second: number; cost: number };

export type Files = { words: ArrayBuffer; families: ArrayBuffer; pairs: ArrayBuffer; clues: ArrayBuffer; kin: readonly (readonly [string, string, string, string, string])[] };

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** A number for each letter, so that the sum over a set of letters names the set. The letters are compared where it matters. */
const MARK = [...LETTERS].map((_, i) => {
  let x = BigInt(i + 1) * 0x9e3779b97f4a7c15n;
  x = ((x ^ (x >> 30n)) * 0xbf58476d1ce4e5b9n) & 0xffffffffffffffffn;
  x = ((x ^ (x >> 27n)) * 0x94d049bb133111ebn) & 0xffffffffffffffffn;
  return Number((x ^ (x >> 31n)) & 0xffffffffffffn);
});
const markOf = (letters: string): number => {
  let sum = 0;
  for (let i = 0; i < letters.length; i++) sum += MARK[letters.charCodeAt(i) - 97]!;
  return sum;
};

export const spelledOf = (text: string): string => [...text.normalize('NFC')].map(foldChar).join('');
const sorted = (letters: string): string => [...letters].sort().join('');

export class AtlasData {
  readonly words: readonly string[];
  readonly #index: ReadonlyMap<string, number>;
  readonly #ids: Int32Array;
  readonly #common: Uint8Array;
  readonly #setOf: Int32Array;
  readonly #sets: readonly string[];
  readonly #byMark = new Map<number, number>();
  /** The words of each set: from #start[s] up to #start[s + 1] in #members. */
  readonly #start: Int32Array;
  readonly #members: Int32Array;
  readonly #pairStart: Int32Array;
  readonly #pairA: Int32Array;
  readonly #pairB: Int32Array;
  readonly #twoOf: Int32Array;
  readonly #families: readonly string[];
  readonly #familyOf = new Map<string, number>();
  readonly #kin: readonly Kin[];
  readonly #clues = new Map<string, Clue[]>();
  readonly #m: Magna;
  readonly #reader: Question;

  constructor(files: Files, m: Magna) {
    this.#m = m;
    this.#reader = question(m, { text: 'a', tier: 'common', kinds: 0, min: 1, max: 0, include: [], exclude: [] });
    const text = new TextDecoder();
    const head = new DataView(files.words);
    const n = head.getUint32(8, true);
    this.words = text.decode(new Uint8Array(files.words, 16, head.getUint32(12, true))).split('\n');
    if (this.words.length !== n) throw new Error('the atlas did not arrive whole');
    this.#index = new Map(this.words.map((w, i) => [w, i]));
    this.#ids = Int32Array.from(this.words, (w) => m.find(w));
    this.#common = Uint8Array.from(this.#ids, (id) => (m.inScope(id, 'common', 0) ? 1 : 0));

    const letters = this.words.map(sorted);
    this.#sets = [...new Set(letters)].sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    this.#sets.forEach((s, i) => this.#byMark.set(markOf(s), i));
    this.#setOf = Int32Array.from(letters, (l) => this.#byMark.get(markOf(l))!);
    const S = this.#sets.length;
    this.#start = new Int32Array(S + 1);
    for (const s of this.#setOf) this.#start[s + 1]!++;
    for (let s = 0; s < S; s++) this.#start[s + 1]! += this.#start[s]!;
    this.#members = new Int32Array(n);
    const next = this.#start.slice();
    this.#setOf.forEach((s, w) => (this.#members[next[s]!++] = w));

    const bytes = new Uint8Array(files.pairs);
    let p = 0;
    const get = (): number => {
      let x = 0;
      for (let shift = 0; ; shift += 7) {
        const b = bytes[p++]!;
        x |= (b & 127) << shift;
        if (b < 128) return x;
      }
    };
    const marks = Float64Array.from(this.#sets, markOf);
    this.#pairStart = new Int32Array(S + 1);
    this.#twoOf = new Int32Array(S);
    const [as, bs]: [number[], number[]] = [[], []];
    for (let s = 0; s < S; s++) {
      let a = 0;
      let count = 0;
      for (let k = get(); k > 0; k--) {
        a += get();
        const b = this.#byMark.get(marks[s]! - marks[a]!)!;
        as.push(a);
        bs.push(b);
        const [x, y] = [this.#size(a), this.#size(b)];
        count += a === b ? (x * (x + 1)) / 2 : x * y;
      }
      this.#twoOf[s] = count;
      this.#pairStart[s + 1] = as.length;
    }
    this.#pairA = Int32Array.from(as);
    this.#pairB = Int32Array.from(bs);

    this.#families = text.decode(files.families).split('\n');
    this.#families.forEach((line, i) => {
      const tab = line.indexOf('\t');
      this.#familyOf.set(sorted(spelledOf(line.slice(0, tab))), i);
    });
    this.#kin = files.kin.map(([a, b, relation, form, gloss]) => ({ a, b, relation: relation as Kin['relation'], form: form as Kin['form'], gloss }));
    for (const line of text.decode(files.clues).split('\n')) {
      const [word, first, second, which] = line.split(' ') as [string, string, string, string];
      const list = this.#clues.get(word) ?? [];
      list.push({ first, second, clue: which === '1' ? first : second });
      this.#clues.set(word, list);
    }
  }

  #size(set: number): number {
    return this.#start[set + 1]! - this.#start[set]!;
  }
  #of(set: number): Int32Array {
    return this.#members.subarray(this.#start[set]!, this.#start[set + 1]!);
  }

  summary(): Summary {
    const n = this.words.length;
    const two = new Int32Array(n);
    let all = 0;
    for (let w = 0; w < n; w++) all += two[w] = this.#twoOf[this.#setOf[w]!]!;
    return { words: n, two: all, families: this.#families.length, list: this.words.join('\n'), counts: two, common: this.#common.slice() };
  }

  /** The two words in the order that reads better, and what the line costs to read. */
  #say(x: number, y: number): Said {
    const [a, b] = [this.#ids[x]!, this.#ids[y]!];
    const said = this.#reader.reading([a, b]);
    const turned = said.ids[0] !== a;
    return { first: turned ? y : x, second: turned ? x : y, cost: Math.round(said.cost * 100) / 100 };
  }

  *#phrases(set: number): Generator<[number, number]> {
    for (let p = this.#pairStart[set]!; p < this.#pairStart[set + 1]!; p++) {
      const [a, b] = [this.#of(this.#pairA[p]!), this.#of(this.#pairB[p]!)];
      const same = this.#pairA[p] === this.#pairB[p];
      for (let i = 0; i < a.length; i++) for (let j = same ? i : 0; j < b.length; j++) yield [a[i]!, b[j]!];
    }
  }

  /** The sets that fit inside any letters at all, for a text that is not one of the words. */
  *#split(letters: string): Generator<[number, number]> {
    const have = new Int8Array(26);
    for (const c of letters) have[c.charCodeAt(0) - 97]!++;
    const mark = markOf(letters);
    for (let a = 0; a < this.#sets.length; a++) {
      const set = this.#sets[a]!;
      if (set.length > letters.length / 2) break;
      const b = this.#byMark.get(mark - markOf(set));
      if (b === undefined || this.#sets[b]!.length !== letters.length - set.length) continue;
      const left = have.slice();
      let fits = true;
      for (const c of set + this.#sets[b]!) if (--left[c.charCodeAt(0) - 97]! < 0) { fits = false; break; }
      if (!fits || (this.#sets[b]!.length === set.length && b < a)) continue;
      const [as, bs] = [this.#of(a), this.#of(b)];
      for (let i = 0; i < as.length; i++) for (let j = a === b ? i : 0; j < bs.length; j++) yield [as[i]!, bs[j]!];
    }
  }

  look(text: string): Found | null {
    const spelled = spelledOf(text);
    if (!spelled || spelled.length > 60) return null;
    const letters = sorted(spelled);
    const mark = markOf(letters);
    const found = this.#byMark.get(mark);
    const set = found !== undefined && this.#sets[found] === letters ? found : null;
    const typed = text.toLowerCase().trim().replace(/\s+/g, ' ');
    const word = this.#index.has(typed) ? typed : null;

    const entries = new Map<string, boolean>();
    const line = this.#familyOf.get(letters);
    if (line !== undefined) for (const e of this.#families[line]!.split('\t')) entries.set(e.replace('^', ''), e[0] === '^');
    if (set !== null) for (const w of this.#of(set)) entries.set(this.words[w]!, false);
    entries.delete(typed);
    const checked = (e: string) => this.#index.has(e);
    const same = [...entries]
      .map(([entry, name]) => ({ entry, name, checked: checked(entry), kin: this.#kin.find((k) => (k.a === entry && k.b === typed) || (k.b === entry && k.a === typed)) ?? null }))
      .sort((a, b) => Number(!!b.kin) - Number(!!a.kin) || Number(b.checked) - Number(a.checked) || Number(a.name) - Number(b.name) || (a.entry < b.entry ? -1 : 1));

    const clues = word ? (this.#clues.get(word) ?? []) : [];
    const two = [...(set !== null ? this.#phrases(set) : this.#split(letters))]
      .map(([x, y]) => {
        const { first, second, cost } = this.#say(x, y);
        const [a, b] = [this.words[first]!, this.words[second]!];
        return { first: a, second: b, cost, clue: clues.find((c) => c.first === a && c.second === b)?.clue ?? null };
      })
      .sort((p, q) => p.cost - q.cost || (p.first < q.first ? -1 : p.first > q.first ? 1 : p.second < q.second ? -1 : 1));

    const step = (to: number, longer: boolean) => {
      const at = this.#byMark.get(to);
      return at !== undefined && this.#sets[at]!.length === letters.length + (longer ? 1 : -1) ? [...this.#of(at)].map((w) => this.words[w]!) : [];
    };
    const more = [...LETTERS].map((letter, i) => ({ letter, words: step(mark + MARK[i]!, true) })).filter((s) => s.words.length > 0);
    const less = [...new Set(letters)].map((letter) => ({ letter, words: step(mark - MARK[letter.charCodeAt(0) - 97]!, false) })).filter((s) => s.words.length > 0);
    return { text: typed, word, same, two, more, less };
  }

  /* ---- lists ---- */

  /** The rows of a table that a list asks for, in the order it asks for; `most` of them, and how many there are. */
  *compose(spec: Spec, most: number): Generator<number, List> {
    const has = spec.has.replace(/[^a-z]/g, '');
    const need = new Int8Array(26);
    for (const c of has) need[c.charCodeAt(0) - 97]!++;
    const starts = spec.starts.replace(/[^a-z]/g, '');
    const ends = spec.ends.replace(/[^a-z]/g, '');
    const fits = (w: number): boolean => {
      const word = this.words[w]!;
      if (word.length < spec.min || word.length > spec.max) return false;
      if (spec.common && !this.#common[w]) return false;
      if (!word.startsWith(starts) || !word.endsWith(ends)) return false;
      if (has) {
        const left = need.slice();
        let short = has.length;
        for (let i = 0; i < word.length; i++) if (left[word.charCodeAt(i) - 97]!-- > 0) short--;
        if (short > 0) return false;
      }
      return true;
    };
    switch (spec.table) {
      case 'two':
        return yield* this.#composeTwo(spec, most, fits);
      case 'one':
        return this.#composeOne(spec, most, fits);
      case 'more':
        return this.#composeMore(spec, most, fits);
      case 'words':
        return this.#composeWords(spec, most, fits);
    }
  }

  *#composeTwo(spec: Spec, most: number, fits: (w: number) => boolean): Generator<number, List> {
    const w = this.words;
    const using = spec.using.trim() ? (this.#index.get(spec.using.trim()) ?? -1) : null;
    const clueOnly = spec.clue;
    type Row = { word: number; first: number; second: number; cost: number };
    const rows: Row[] = [];
    const better = (p: Row, q: Row) => p.cost - q.cost || p.word - q.word || p.first - q.first || p.second - q.second;
    let floor = Infinity;
    let n = 0;
    for (let s = 0; s < this.#sets.length; s++) {
      if (s % 1500 === 1499) yield s / this.#sets.length;
      if (this.#twoOf[s] === 0 || this.#sets[s]!.length < spec.min) continue;
      if (this.#sets[s]!.length > spec.max) break;
      const targets = [...this.#of(s)].filter(fits);
      if (targets.length === 0) continue;
      const pick = (x: number, y: number) => {
        if (using !== null && x !== using && y !== using) return;
        if (spec.common && !(this.#common[x] && this.#common[y])) return;
        const [a, b] = [w[x]!, w[y]!];
        let said: Said | null = null;
        for (const t of targets) {
          if (spec.uncut && (a + b === w[t] || b + a === w[t])) continue;
          if (clueOnly && !this.#clues.get(w[t]!)?.some((c) => (c.first === a && c.second === b) || (c.first === b && c.second === a))) continue;
          n++;
          said ??= this.#say(x, y);
          if (said.cost > floor) continue;
          rows.push({ word: t, ...said });
          // Keeps the best and lets the rest go, now and then rather than at every row.
          if (rows.length > most * 2 + 2000) {
            rows.sort(better);
            rows.length = most;
            floor = rows[most - 1]!.cost;
          }
        }
      };
      if (clueOnly && !targets.some((t) => this.#clues.has(w[t]!))) continue;
      for (const [x, y] of this.#phrases(s)) pick(x, y);
    }
    rows.sort(better);
    const clue = (r: Row) => this.#clues.get(w[r.word]!)?.find((c) => c.first === w[r.first] && c.second === w[r.second])?.clue ?? '';
    return {
      n,
      columns: ['word', 'first', 'second', 'cost', 'clue'],
      rows: rows.slice(0, most).map((r) => [w[r.word]!, w[r.first]!, w[r.second]!, r.cost.toFixed(2), clue(r)]),
    };
  }

  #composeOne(spec: Spec, most: number, fits: (w: number) => boolean): List {
    const rows: { key: number; row: string[] }[] = [];
    this.words.forEach((word, w) => {
      if (!fits(w)) return;
      const others = [...this.#of(this.#setOf[w]!)].filter((x) => x !== w && (!spec.common || this.#common[x])).map((x) => this.words[x]!);
      if (others.length > 0) rows.push({ key: others.length, row: [word, others.join(' '), String(others.length)] });
    });
    if (spec.order === 'most') rows.sort((a, b) => b.key - a.key);
    if (spec.order === 'longest') rows.sort((a, b) => b.row[0]!.length - a.row[0]!.length);
    return { n: rows.length, columns: ['word', 'one_word', 'one_word_count'], rows: rows.slice(0, most).map((r) => r.row) };
  }

  #composeMore(spec: Spec, most: number, fits: (w: number) => boolean): List {
    const rows: string[][] = [];
    let n = 0;
    this.words.forEach((word, w) => {
      if (!fits(w)) return;
      const mark = markOf(word);
      for (let c = 0; c < 26; c++) {
        const to = this.#byMark.get(mark + MARK[c]!);
        if (to === undefined || this.#sets[to]!.length !== word.length + 1) continue;
        for (const r of this.#of(to)) {
          if (spec.common && !this.#common[r]) continue;
          const result = this.words[r]!;
          if (spec.uncut && isPutIn(word, result)) continue;
          n++;
          if (rows.length < most || spec.order === 'longest') rows.push([word, LETTERS[c]!, result]);
        }
      }
    });
    if (spec.order === 'longest') rows.sort((a, b) => b[0]!.length - a[0]!.length);
    return { n, columns: ['word', 'letter', 'result'], rows: rows.slice(0, most) };
  }

  #composeWords(spec: Spec, most: number, fits: (w: number) => boolean): List {
    const rows: { two: number; row: string[] }[] = [];
    this.words.forEach((word, w) => {
      if (!fits(w)) return;
      const set = this.#setOf[w]!;
      const [one, two] = [this.#size(set) - 1, this.#twoOf[set]!];
      if (spec.alone && (one > 0 || two > 0)) return;
      rows.push({ two, row: [word, String(word.length), String(one), String(two)] });
    });
    if (spec.order === 'most') rows.sort((a, b) => b.two - a.two);
    if (spec.order === 'longest') rows.sort((a, b) => b.row[0]!.length - a.row[0]!.length);
    return { n: rows.length, columns: ['word', 'length', 'one_word_count', 'two_word_count'], rows: rows.slice(0, most).map((r) => r.row) };
  }

  /* ---- questions the filters cannot ask ---- */

  kin(): List {
    const rows = this.#kin.filter((k) => k.form === '').map((k) => [k.a, k.b, k.gloss] as string[]);
    return { n: rows.length, columns: ['a', 'b', 'definition'], rows };
  }

  /** Entries of more than one word whose letters make another entry, the longest first. */
  phrases(most: number): List {
    const rows: { n: number; row: string[] }[] = [];
    for (const line of this.#families) {
      const all = line.split('\t');
      if (all.some((e) => e[0] === '^') || all.length > 4) continue;
      const several = all.filter((e) => e.includes(' '));
      if (several.length === 0) continue;
      // Two phrases that share a word, or two spellings of one, are not much of a surprise.
      const parts = all.map((e) => new Set(e.split(/[ -]/)));
      const apart = parts.every((p, i) => parts.slice(i + 1).every((q) => ![...p].some((a) => [...q].some((b) => a.length > 2 && b.length > 2 && alike(a, b)))));
      if (apart) rows.push({ n: spelledOf(all[0]!).length, row: [several[0]!, all.filter((e) => e !== several[0]).join(', ')] });
    }
    rows.sort((a, b) => b.n - a.n || (a.row[0]! < b.row[0]! ? -1 : 1));
    return { n: rows.length, columns: ['phrase', 'same letters'], rows: rows.slice(0, most).map((r) => r.row) };
  }

  /** The longest ways to build a word one letter at a time, every step a common word and no step just putting the letter in. */
  ladders(most: number): List {
    const before = new Int32Array(this.words.length).fill(-1);
    const height = new Int32Array(this.words.length);
    const order = [...this.words.keys()].filter((w) => this.#common[w]).sort((a, b) => this.words[a]!.length - this.words[b]!.length);
    for (const w of order) {
      const word = this.words[w]!;
      const mark = markOf(word);
      for (const letter of new Set(word)) {
        const from = this.#byMark.get(mark - MARK[letter.charCodeAt(0) - 97]!);
        if (from === undefined || this.#sets[from]!.length !== word.length - 1) continue;
        for (const x of this.#of(from)) {
          if (!this.#common[x] || (word.length > 3 && isPutIn(this.words[x]!, word))) continue;
          if (height[x]! + 1 > height[w]!) {
            height[w] = height[x]! + 1;
            before[w] = x;
          }
        }
      }
    }
    const tops = order.sort((a, b) => height[b]! - height[a]! || (this.words[a]! < this.words[b]! ? -1 : 1)).slice(0, most);
    const rows = tops.map((top) => {
      const chain: string[] = [];
      for (let w = top; w >= 0; w = before[w]!) chain.unshift(this.words[w]!);
      return [this.words[top]!, String(chain.length - 1), chain.join(' → ')];
    });
    return { n: rows.length, columns: ['word', 'letters added', 'the way up'], rows };
  }

  /* ---- from one word to another ---- */

  /**
   * The shortest way from one word to another. Each step shuffles the letters and adds one, drops one, or trades one for
   * another, and every step is a word. Everyday words are tried first, and all of them when those do not reach.
   */
  connect(from: string, to: string): Chain | { lost: string } {
    const [a, b] = [this.#index.get(from), this.#index.get(to)];
    if (a === undefined) return { lost: from };
    if (b === undefined) return { lost: to };
    for (const everyday of [true, false]) {
      const sets = this.#route(this.#setOf[a]!, this.#setOf[b]!, everyday);
      if (!sets) continue;
      const price = (w: number) => this.#m.priceOf(this.#ids[w]!) + (this.#common[w] ? 0 : 10);
      const words = sets.map((s, i) => (i === 0 ? a : i === sets.length - 1 ? b : [...this.#of(s)].reduce((x, y) => (price(y) < price(x) ? y : x))));
      if (sets.length === 1 && a !== b) words.push(b);
      return { everyday, words: words.map((w) => this.words[w]!) };
    }
    return { everyday: false, words: [] };
  }

  #route(from: number, to: number, everyday: boolean): number[] | null {
    if (from === to) return [from];
    const open = (s: number) => s === from || s === to || !everyday || [...this.#of(s)].some((w) => this.#common[w]);
    const seen: [Map<number, number>, Map<number, number>] = [new Map([[from, -1]]), new Map([[to, -1]])];
    let edge: [number[], number[]] = [[from], [to]];
    while (edge[0].length > 0 && edge[1].length > 0) {
      const side = edge[0].length <= edge[1].length ? 0 : 1;
      const next: number[] = [];
      for (const s of edge[side]) {
        for (const t of this.#near(s)) {
          if (seen[side].has(t) || !open(t)) continue;
          seen[side].set(t, s);
          if (seen[1 - side]!.has(t)) {
            const path: number[] = [];
            for (let x = t; x >= 0; x = seen[0].get(x)!) path.unshift(x);
            for (let x = seen[1].get(t)!; x >= 0; x = seen[1].get(x)!) path.push(x);
            return path;
          }
          next.push(t);
        }
      }
      edge = side === 0 ? [next, edge[1]] : [edge[0], next];
    }
    return null;
  }

  *#near(s: number): Generator<number> {
    const letters = this.#sets[s]!;
    const mark = markOf(letters);
    const at = (m: number, without: string, added: string) => {
      const t = this.#byMark.get(m);
      return t !== undefined && this.#sets[t] === sorted(letters.replace(without, '') + added) ? t : -1;
    };
    for (let c = 0; c < 26; c++) {
      const t = at(mark + MARK[c]!, '', LETTERS[c]!);
      if (t >= 0) yield t;
    }
    for (const letter of new Set(letters)) {
      const less = mark - MARK[letter.charCodeAt(0) - 97]!;
      const t = at(less, letter, '');
      if (t >= 0) yield t;
      for (let c = 0; c < 26; c++) {
        if (LETTERS[c] === letter) continue;
        const u = at(less + MARK[c]!, letter, LETTERS[c]!);
        if (u >= 0) yield u;
      }
    }
  }
}

/** Whether a longer word is the shorter one with a letter put in, the rest where it was. */
export function isPutIn(word: string, longer: string): boolean {
  let i = 0;
  while (i < word.length && word[i] === longer[i]) i++;
  return word.slice(i) === longer.slice(i + 1);
}

/** Whether two words are likely forms of one: they start the same for most of their length. */
function alike(a: string, b: string): boolean {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i >= Math.max(3, Math.min(a.length, b.length) - 2) || a === b;
}

export type { Column };
