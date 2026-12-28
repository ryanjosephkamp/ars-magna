/**
 * The engine's page side: sets a question, counts its anagrams, finds the ones that read best, and finds any one by its
 * place. The work itself is in `engine/magna.c`.
 *
 * Long work is written as generators that pause now and then, so a worker can hear a newer question in between.
 */
import { NUMERALS, SYMBOLS, TIER_NUMBER, readBook, symbolOf, type Book } from './dictionary.ts';
import { tables, vowel } from './grammar.ts';
import type { Tier } from './protocol.ts';

type Exports = Record<string, (...args: number[]) => number> & { memory: WebAssembly.Memory; ask(tier: number, min: number, alone: bigint, strict: number): number };

/** What each thing counts for when the search weighs one answer against another. */
export const WEIGH = {
  word: 0.55, price: 0.6, one: 0.7, two: 0.35, read: 1.6, own: 2.4, repeat: 1.1,
  pool: 6000, poolLong: 2500, poolFar: 500, wide: 900, wideFar: 600, farWide: 1200, told: 1500,
  dense: 2e7, far: 4e6, farTable: 3e6, sketch: 4e6, heat: 0.4, exact: 300, rounds: 3, tax: 2,
};

export type Ask = {
  /** The text's letters, digits and symbols, with single spaces between its words. */
  readonly text: string;
  readonly tier: Tier;
  /** Class bits of the terms let in beside the words. */
  readonly kinds: number;
  readonly min: number;
  /** The most words a result may have; 0 for any number. */
  readonly max: number;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
};

export type Count = { readonly kind: 'exact'; readonly n: bigint } | { readonly kind: 'about'; readonly log10: number } | { readonly kind: 'many' };

/** One answer: its words in the order that reads best, and what they cost to read. Lower is better. */
export type Best = { readonly ids: readonly number[]; readonly cost: number; readonly read: number };

/** What became of the text's own row: the text is never one of its own answers. */
export type OwnRow = { readonly ids: readonly number[]; readonly swap: { readonly at: number; readonly to: number } | null };

export const NUMERALS_BIT = 1;
/** The most places above the filled table that a count remembers, as a power of two: two million, or 64 MB. */
const MEMORY = 21;

export class QuestionError extends Error {}

export class Magna {
  readonly book: Book;
  #x: Exports;
  #base: number;
  /** Which question the engine's memory holds. */
  #held: Question | null = null;
  #itemOfSet: Uint32Array | null = null;
  #extra: string[] = [];
  /** The most bytes the engine may take. */
  #cap = 1.2e9;

  private constructor(x: Exports, book: Book) {
    this.#x = x;
    this.book = book;
    const grammar = tables();
    const at = [0];
    const tag: number[] = [];
    const cost: number[] = [];
    for (const u of book.uses) {
      for (const [t, c] of u) { tag.push(t); cost.push(c); }
      at.push(tag.length);
    }
    x.set_cap!(this.#cap);
    const room = book.size + NUMERALS;
    const text = this.#put(book.text);
    const off = this.#put(book.off);
    x.dict!(room, text, off, this.#put(book.tier));
    x.kinds!(this.#put(book.kind));
    const sound = new Uint8Array(room);
    for (let i = 0; i < book.size; i++) {
      // Only the few words that begin with a letter that can go either way need looking at in full.
      const c = book.text[book.off[i]!]!;
      sound[i] = c === 0 || c === 8 ? 1 : c === 4 || c === 7 || c === 14 || c === 20 ? (vowel(this.word(i)) ? 1 : 0) : 0;
    }
    x.grammar!(
      grammar.states.length, grammar.tags, this.#put(grammar.next), this.#put(grammar.cost), this.#put(grammar.end), this.#put(grammar.sound),
      this.#put(sound), this.#put(book.use), this.#put(Uint32Array.from(at)), this.#put(Uint8Array.from(tag)), this.#put(Float32Array.from(cost)),
    );
    this.#base = off;
    this.#text = text;
    this.weigh(WEIGH);
    x.mark!();
    x.redo!(book.size, book.size);
  }
  #text: number;

  static async load(wasm: BufferSource | WebAssembly.Module, dict: Uint8Array, tiers: Uint8Array | null, classes: Uint8Array | null, reading: Uint8Array | null): Promise<Magna> {
    const made = await WebAssembly.instantiate(wasm as BufferSource, {});
    const instance = (made as unknown as { instance?: WebAssembly.Instance }).instance ?? (made as unknown as WebAssembly.Instance);
    return new Magna(instance.exports as unknown as Exports, readBook(dict, tiers, classes, reading));
  }

  #put(a: ArrayBufferView): number {
    const at = this.#x.alloc!(a.byteLength) >>> 0;
    new Uint8Array(this.#x.memory.buffer).set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at);
    return at;
  }
  u32(at: number, n: number): Uint32Array { return new Uint32Array(this.#x.memory.buffer, at >>> 0, n); }
  f32(at: number, n: number): Float32Array { return new Float32Array(this.#x.memory.buffer, at >>> 0, n); }
  u8(at: number, n: number): Uint8Array { return new Uint8Array(this.#x.memory.buffer, at >>> 0, n); }
  wideAt(at: number): bigint { const v = new BigUint64Array(this.#x.memory.buffer, at >>> 0, 2); return v[0]! | (v[1]! << 64n); }
  get x(): Exports { return this.#x; }
  get cap(): number { return this.#cap; }
  set cap(bytes: number) { this.#cap = bytes; this.#x.set_cap!(bytes); }

  weigh(w: typeof WEIGH): void {
    const { book } = this;
    const p = this.f32(this.#x.prices!(), book.size + NUMERALS);
    for (let i = 0; i < p.length; i++) {
      const long = book.off[i + 1]! - book.off[i]!;
      p[i] = w.word + (w.price * book.price[i]!) / 20 + (long === 1 ? w.one : long === 2 ? w.two : 0);
    }
  }

  word(id: number): string {
    const { book } = this;
    if (id >= book.size) return this.#extra[id - book.size] ?? '';
    let s = '';
    for (let k = book.off[id]!; k < book.off[id + 1]!; k++) s += SYMBOLS[book.text[k]!];
    return s;
  }

  #compare(id: number, codes: readonly number[]): number {
    const { off, text } = this.book;
    const a = off[id]!;
    const n = off[id + 1]! - a;
    for (let k = 0; k < n && k < codes.length; k++) {
      const d = SYMBOLS.charCodeAt(text[a + k]!) - SYMBOLS.charCodeAt(codes[k]!);
      if (d !== 0) return d;
    }
    return n - codes.length;
  }

  /** The number of a word or a term, or -1. */
  find(word: string): number {
    const codes = [...word].map(symbolOf);
    if (codes.length === 0 || codes.includes(255)) return -1;
    const { alpha, words, size } = this.book;
    for (const [from, to] of [[0, words], [words, size]] as const) {
      let lo = from;
      let hi = to;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const c = this.#compare(alpha[mid]!, codes);
        if (c === 0) return alpha[mid]!;
        if (c < 0) lo = mid + 1; else hi = mid;
      }
    }
    return -1;
  }

  inScope(id: number, tier: Tier, kinds: number): boolean {
    return id >= 0 && (this.book.kind[id] ? (this.book.kind[id]! & kinds) !== 0 : this.book.tier[id]! <= TIER_NUMBER[tier]);
  }

  /** Every spelling of a word's letters in scope, the best known first. */
  spellings(id: number, tier: Tier, kinds: number): number[] {
    const { set, setAt } = this.book;
    const out: number[] = [];
    for (let i = setAt[set[id]!]!; i < setAt[set[id]! + 1]!; i++) if (this.inScope(i, tier, kinds)) out.push(i);
    return out;
  }

  /** Puts a question into the engine's memory, unless it is there already. */
  hold(q: Question): void {
    if (this.#held === q) return;
    const { x, book } = { x: this.#x, book: this.book };
    this.#held = q;
    this.#itemOfSet = null;
    q.counted = false;
    q.filed = false;
    const bans = this.u8(x.bans!(), book.size + NUMERALS);
    bans.fill(0);
    for (const id of q.banned) bans[id] = 1;
    this.#extra = q.numerals;
    if (q.numerals.length > 0) {
      const off = this.u32(this.#base, book.size + NUMERALS + 1);
      let at = off[book.size]!;
      const text = this.u8(this.#text, book.text.length);
      q.numerals.forEach((s, i) => {
        for (const c of s) text[at++] = symbolOf(c);
        off[book.size + i + 1] = at;
      });
      const kinds = this.#kindsAt();
      for (let i = 0; i < q.numerals.length; i++) kinds[book.size + i] = NUMERALS_BIT;
    }
    x.redo!(book.size, book.size + q.numerals.length);
    this.u8(x.want_!(), 64).set(q.want);
    x.rule_clear!();
    if (q.room > 0) x.rule!(5, 0, q.room);
    x.allow!(q.ask.kinds);
    q.fit = q.left > 0 ? x.ask(TIER_NUMBER[q.ask.tier], Math.max(1, q.ask.min), 0n, 0) : 0;
    q.steps = q.fit > 0 ? x.prepare!(1) : 0;
  }
  #kinds = 0;
  #kindsAt(): Uint16Array {
    // The column was put in memory by the constructor; where is worked out once from what the engine was given.
    if (!this.#kinds) this.#kinds = this.#x.kinds_at!();
    return new Uint16Array(this.#x.memory.buffer, this.#kinds >>> 0, this.book.size + NUMERALS);
  }

  holds(q: Question): boolean { return this.#held === q; }

  /** How little known a word is, from 0 up. */
  priceOf(id: number): number { return this.book.price[id]! / 20; }

  /** How many terms each class has. */
  classCounts(): number[] {
    const out = new Array<number>(8).fill(0);
    for (let i = 0; i < this.book.size; i++) for (let b = 0, k = this.book.kind[i]!; k; b++, k >>= 1) if (k & 1) out[b]!++;
    return out;
  }

  /** Every spelling of some letters in a dictionary, the best known first, whether or not they come as a word of it. */
  spellingsOf(letters: string, tier: Tier): string[] {
    let id = this.find(letters);
    if (id < 0) {
      const { size, off, text } = this.book;
      const want = [...letters].map(symbolOf).sort((a, b) => a - b);
      if (want.length === 0 || want.includes(255)) return [];
      const sum = want.reduce((s, c) => s + c * c, 0);
      for (let i = 0; i < size && id < 0; i++) {
        if (off[i + 1]! - off[i]! !== want.length) continue;
        let s = 0;
        for (let k = off[i]!; k < off[i + 1]!; k++) s += text[k]! * text[k]!;
        if (s === sum && [...text.subarray(off[i]!, off[i + 1]!)].sort((a, b) => a - b).join() === want.join()) id = i;
      }
    }
    return id < 0 ? [] : this.spellings(id, tier, 0).map((i) => this.word(i));
  }

  /** Which of the engine's words stands for each set of letters, in the question it holds. */
  itemOfSet(id: number): number {
    const { x, book } = { x: this.#x, book: this.book };
    if (!this.#itemOfSet) {
      const map = new Uint32Array(book.setAt.length + NUMERALS);
      const n = x.file_many!();
      const items = this.u32(x.file_at!(), n).slice();
      for (const item of items) map[this.setOf(x.item_id!(item))] = item + 1;
      this.#itemOfSet = map;
    }
    return this.#itemOfSet[this.setOf(id)]! - 1;
  }
  setOf(id: number): number { return id < this.book.size ? this.book.set[id]! : this.book.setAt.length + id - this.book.size; }
}

/** One question: a text's letters under one set of rules. */
export class Question {
  readonly ask: Ask;
  readonly letters: string;
  /** The words every answer has, as typed. */
  readonly kept: readonly number[];
  readonly banned: readonly number[];
  readonly numerals: string[];
  readonly want = new Uint8Array(64);
  /** Letters left once the kept words are taken out. */
  left = 0;
  /** How many more words there may be; 0 for any number. */
  room = 0;
  /** True when the kept words alone are already too many. */
  readonly full: boolean;
  own: OwnRow | null = null;
  ownDropped = false;
  fit = 0;
  steps = 0;
  counted = false;
  filed = false;
  count: Count | null = null;
  #ownAt: bigint | null = null;
  #m: Magna;

  constructor(m: Magna, ask: Ask, numerals: string[]) {
    this.#m = m;
    this.ask = ask;
    this.numerals = numerals;
    this.letters = ask.text.replaceAll(' ', '');
    const need = new Int32Array(64);
    for (const c of this.letters) need[symbolOf(c)]!++;
    if (need.some((n) => n > 127)) throw new QuestionError(`"${SYMBOLS[need.findIndex((n) => n > 127)]}" appears more than 127 times`);
    this.banned = ask.exclude.map((w) => m.find(w)).filter((id) => id >= 0);
    this.kept = ask.include.map((w) => {
      const id = m.find(w);
      if (id >= 0 && this.banned.includes(id)) throw new QuestionError(`"${w}" is both included and excluded`);
      if (!m.inScope(id, ask.tier, ask.kinds)) throw new QuestionError(`"${w}" is not in this dictionary tier`);
      for (const c of w) if (--need[symbolOf(c)]! < 0) throw new QuestionError(`"${w}" does not fit in the input letters`);
      return id;
    });
    for (let i = 0; i < 64; i++) { this.want[i] = need[i]!; this.left += need[i]!; }
    this.full = ask.max > 0 && this.kept.length + (this.left > 0 ? 1 : 0) > ask.max;
    // A limit no answer could reach is no limit, and costs nothing.
    if (ask.max > 0 && ask.max - this.kept.length < this.left) this.room = ask.max - this.kept.length;
    this.#findOwn();
  }

  /** Whether a word may be in an answer to this question. */
  #allowed(id: number): boolean {
    const { book } = this.#m;
    if (id >= book.size) return true;
    if (this.banned.includes(id) || !this.#m.inScope(id, this.ask.tier, this.ask.kinds)) return false;
    return book.kind[id] !== 0 || book.off[id + 1]! - book.off[id]! >= this.ask.min;
  }

  /**
   * The text's own row. When it can be spelled another way, one word takes its next best spelling, so "below" shows
   * `elbow`. When it cannot, the row is left out, and the count is one fewer.
   */
  #findOwn(): void {
    const m = this.#m;
    const tokens = this.ask.text.split(' ').filter(Boolean);
    if (tokens.length === 0 || (this.ask.max > 0 && tokens.length > this.ask.max)) return;
    const ids: number[] = [];
    for (const t of tokens) {
      let id = m.find(t);
      if (!m.inScope(id, this.ask.tier, this.ask.kinds)) { const k = this.numerals.indexOf(t); id = k < 0 ? -1 : m.book.size + k; }
      if (id < 0 || this.banned.includes(id)) return;
      ids.push(id);
    }
    const free = ids.map((id) => m.setOf(id));
    const sets = free.slice();
    for (const k of this.kept) { const at = free.indexOf(m.setOf(k)); if (at < 0) return; free.splice(at, 1); }
    const spell = (set: number): number[] => {
      if (set >= m.book.setAt.length) return [m.book.size + set - m.book.setAt.length];
      const out: number[] = [];
      for (let i = m.book.setAt[set]!; i < m.book.setAt[set + 1]!; i++) if (this.#allowed(i)) out.push(i);
      return out;
    };
    const lists = free.map(spell);
    if (lists.some((l) => l.length === 0)) return;
    const shown = [...this.kept, ...lists.map((l) => l[0]!)].sort((a, b) => a - b);
    if (shown.join() !== ids.slice().sort((a, b) => a - b).join()) { this.own = { ids: sets, swap: null }; return; }
    let best: { at: number; to: number } | null = null;
    lists.forEach((l, i) => {
      if (l.length < 2) return;
      const better = !best || m.book.zipf[l[1]!]! > m.book.zipf[best.to]! || (m.book.zipf[l[1]!] === m.book.zipf[best.to] && m.word(l[1]!) < m.word(best.to));
      if (better) best = { at: free[i]!, to: l[1]! };
    });
    this.own = { ids: sets, swap: best };
    this.ownDropped = best === null;
  }

  /** True when the words are the text's own, in any order. */
  isText(ids: readonly number[]): boolean {
    return ids.map((i) => this.word(i)).sort().join(' ') === this.ask.text.split(' ').sort().join(' ');
  }

  /** The digits and symbols of the text that no word of this question has. */
  unused(): string {
    const { x } = this.#m;
    this.#m.hold(this);
    const out: string[] = [];
    for (const c of new Set(this.letters)) {
      const s = symbolOf(c);
      if (s > 25 && this.want[s] && !(this.fit > 0 && x.any_with!(s))) out.push(c);
    }
    return out.join('');
  }

  /**
   * How many answers there are: exactly, unless that would take more than `work` additions or `points` numbers held at
   * once, and then about how many. Yields how far along it is, from 0 to 1.
   */
  *counting(work: number, points: number): Generator<number, Count> {
    const { x } = this.#m;
    const none = (n: bigint): Count => (this.count = { kind: 'exact', n: this.ownDropped && n > 0n ? n - 1n : n });
    if (this.letters.length === 0 || this.full) return (this.count = { kind: 'exact', n: 0n });
    if (this.left === 0) return none(1n);
    this.#m.hold(this);
    if (this.fit === 0) return x.axes!() > 0 ? none(0n) : (this.count = { kind: 'many' });
    /** Places in the lattice are 64-bit numbers; a text with more has no exact count here. */
    const about = (): Count => {
      if (this.ask.max > 0 && this.room > 0) return (this.count = { kind: 'many' });
      const g = x.guess!() / Math.LN10;
      return (this.count = g > 0 && Number.isFinite(g) ? { kind: 'about', log10: g } : { kind: 'many' });
    };
    if (this.tooLong || x.plan!(1, points) > work) return about();
    // First in 64 bits with a small memory for the top of the lattice, then with a larger one if that ran out of room, and
    // in 128 bits if the count, or a part of it, does not fit in 64.
    let wide = 0;
    for (let bits = 18; bits <= MEMORY; ) {
      if (wide || bits > 18) { this.#m.hold(this.#again()); x.plan!(1, wide ? points / 2 : points); }
      x.wide!(wide);
      const axes = x.begin!(1, bits);
      if (axes < 0 || x.out_of_memory!()) return about();
      let all = 0;
      let done = 0;
      for (let i = 0; i < axes; i++) all += x.fills!(i);
      for (let i = 0; i < axes; i++) for (let j = 1, n = x.fills!(i); j <= n; j++) { x.fill_part!(i, 1, j); yield ++done / all; }
      const n = this.#m.wideAt(x.count!());
      if (x.spilled!()) { bits += 3; continue; }
      if (!wide && x.overflowed!()) { wide = 1; continue; }
      this.counted = true;
      return none(n);
    }
    return about();
  }
  /** Marks the engine's memory as holding nothing, so that the question is set again from the start. */
  #again(): Question {
    const other = new Question(this.#m, { ...this.ask, text: '' , include: [] }, []);
    this.#m.hold(other);
    return this;
  }

  /** Files the full list, so any answer can be found by its place. The count has to be exact. */
  file(): boolean {
    const m = this.#m;
    m.hold(this);
    if (!this.counted) return false;
    if (!this.filed) {
      this.filed = !!m.x.file!();
      m.x.from_all!();
      if (this.filed && this.ownDropped) this.#ownAt = this.#place(this.own!.ids);
    }
    return this.filed;
  }

  #place(sets: readonly number[]): bigint | null {
    const m = this.#m;
    const free = sets.slice();
    for (const k of this.kept) { const at = free.indexOf(m.setOf(k)); if (at < 0) return null; free.splice(at, 1); }
    for (let i = 0; i < free.length; i++) {
      const set = free[i]!;
      const id = set < m.book.setAt.length ? m.book.setAt[set]! : m.book.size + set - m.book.setAt.length;
      const item = m.itemOfSet(id);
      if (item < 0) return null;
      m.u32(m.x.row!(), 256)[i] = item;
    }
    const at = m.wideAt(m.x.rank_of!(free.length));
    return at === (1n << 128n) - 1n ? null : at;
  }

  /** The place in the full list of the row with these words, or null when it is not one of the answers. */
  placeOf(ids: readonly number[]): bigint | null {
    if (this.left === 0) return 0n;
    if (!this.file()) return null;
    const at = this.#place(ids.map((i) => this.#m.setOf(i)));
    if (at === null || this.#ownAt === null) return at;
    return at === this.#ownAt ? null : at > this.#ownAt ? at - 1n : at;
  }

  /** `most` answers from a place on, as the full list files them. */
  rows(from: bigint, most: number): number[][] {
    const m = this.#m;
    if (this.count?.kind !== 'exact' || from >= this.count.n || most <= 0) return [];
    if (this.left === 0) return [this.spell(this.kept.map((k) => m.setOf(k)), this.kept.slice())];
    if (!this.file()) return [];
    const out: number[][] = [];
    const own = this.#ownAt;
    let at = own !== null && from >= own ? from + 1n : from;
    const arg = new BigUint64Array(m.x.memory.buffer, m.x.arg!() >>> 0, 2);
    arg[0] = at & 0xffffffffffffffffn;
    arg[1] = at >> 64n;
    m.x.walk_from!();
    const room = 1 << 16;
    const buffer = m.x.walk_room!(room);
    while (out.length < most) {
      const n = m.x.walk!(Math.min(4096, most - out.length + 1), buffer, room);
      if (n === 0) break;
      const seen = m.u32(buffer, room);
      for (let r = 0, p = 0; r < n && out.length < most; r++) {
        const long = seen[p++]!;
        if (at !== own) {
          const ids = this.kept.slice();
          for (let k = 0; k < long; k++) ids.push(m.x.item_id!(seen[p + k]!));
          out.push(this.spell(ids.map((i) => m.setOf(i)), ids));
        }
        p += long;
        at++;
      }
      if (out.length >= most) break;
    }
    return out;
  }

  /** The text's own row takes another spelling, where it has one. */
  spell(sets: readonly number[], ids: number[]): number[] {
    const own = this.own;
    if (!own || !own.swap || sets.length !== own.ids.length) return ids;
    if (sets.slice().sort((a, b) => a - b).join() !== own.ids.slice().sort((a, b) => a - b).join()) return ids;
    for (let i = ids.length - 1; i >= this.kept.length; i--) if (this.#m.setOf(ids[i]!) === own.swap.at) { ids[i] = own.swap.to; break; }
    return ids;
  }

  /** The words that fit what is left, once `ids` are taken, and how many answers go on from each. Needs an exact count. */
  next(ids: readonly number[]): { left: bigint; words: { id: number; ways: bigint }[] } | null {
    const m = this.#m;
    if (!this.file()) return null;
    m.x.from_all!();
    try {
      for (const id of ids) if (!m.x.keep!(id)) return null;
      const left = m.wideAt(m.x.ways_start!());
      const n = m.x.file_many!();
      const words: { id: number; ways: bigint }[] = [];
      const items = m.u32(m.x.file_at!(), n).slice();
      for (const item of items) {
        const ways = m.wideAt(m.x.ways_with!(item));
        if (ways > 0n) words.push({ id: m.x.item_id!(item), ways });
      }
      return { left, words };
    } finally { m.x.from_all!(); }
  }

  /**
   * What the full list has under a beginning: every word that can come next, in the list's own order, with the place its
   * answers start at and how many they are. Null when nothing is filed that way or the count is not exact.
   */
  under(ids: readonly number[]): { id: number; at: bigint; ways: bigint }[] | null {
    const m = this.#m;
    if (this.count?.kind !== 'exact' || this.left === 0 || !this.file()) return null;
    m.x.from_all!();
    const row = ids.map((id) => m.itemOfSet(id));
    if (row.some((i) => i < 0)) return null;
    m.u32(m.x.row!(), 256).set(row);
    const room = 1 << 16;
    const buffer = m.x.walk_room!(room);
    const n = m.x.under!(row.length, buffer, room);
    if (n === 0xffffffff || n < 0) return null;
    let at = m.wideAt(m.x.arg!());
    const seen = m.u32(buffer, n * 5).slice();
    const own = this.#ownAt;
    const out: { id: number; at: bigint; ways: bigint }[] = [];
    for (let i = 0; i < n * 5; i += 5) {
      const all = BigInt(seen[i + 1]!) | (BigInt(seen[i + 2]!) << 32n) | (BigInt(seen[i + 3]!) << 64n) | (BigInt(seen[i + 4]!) << 96n);
      const mine = own !== null && own >= at && own < at + all ? 1n : 0n;
      if (all > mine) out.push({ id: m.x.item_id!(seen[i]!), at: own !== null && at > own ? at - 1n : at, ways: all - mine });
      at += all;
    }
    return out;
  }

  /** Whether the engine holds this question, counted, so that answers can be looked up by place. */
  get held(): boolean { return this.left === 0 || (this.#m.holds(this) && this.counted); }

  /** How many different sets of letters fit. */
  candidates(): number {
    if (this.left === 0) return 0;
    this.#m.hold(this);
    return this.steps;
  }

  /** A word of this question, its own numerals included. */
  word(id: number): string { return id < this.#m.book.size ? this.#m.word(id) : this.numerals[id - this.#m.book.size]!; }

  /** Every word that fits, by its best spelling, and how little known it is. */
  fitting(): { id: number; price: number }[] {
    const m = this.#m;
    m.hold(this);
    const seen = new Set<number>();
    const out: { id: number; price: number }[] = [];
    for (let i = 0; i < this.fit; i++) {
      const id = m.x.item_id!(i);
      if (seen.has(m.setOf(id))) continue;
      seen.add(m.setOf(id));
      out.push({ id, price: m.priceOf(id) });
    }
    return out;
  }

  /** Whether the letters are more than one search can hold at once. */
  get tooLong(): boolean {
    if (this.left === 0) return false;
    let places = 1;
    for (const n of this.want) places *= n + 1;
    return places > 9e18 || this.left > 110;
  }

  /** The answers that read best, best first. Pauses now and then. */
  *best(most: number, w: typeof WEIGH = WEIGH, late: () => boolean = () => false): Generator<number, Best[]> {
    const m = this.#m;
    const { x } = m;
    if (this.letters.length === 0 || this.full) return [];
    const kept = this.kept;
    if (this.tooLong) return [];
    if (this.left === 0) {
      const ids = this.spell(kept.map((k) => m.setOf(k)), kept.slice());
      if (this.isText(ids)) return [];
      const read = this.#read(ids);
      return [{ ids: read.ids, cost: read.cost, read: read.cost }];
    }
    m.hold(this);
    if (this.fit === 0 || !x.price!()) return [];
    const far = x.lattice!() > w.far;
    const axes = x.new_best!(far ? w.farTable : w.dense, 18);
    if (axes < 0) return [];
    for (let i = 0; i < axes; i++) for (let j = 1, n = x.fills!(i); j <= n; j++) { x.fill_part!(i, 2, j); yield 0; }
    x.from_all!();
    x.results!(far ? w.poolFar : this.left > 22 ? w.poolLong : w.pool);
    let farOk = true;
    if (far) {
      const parts = x.sketch!(w.heat, w.sketch);
      farOk = parts >= 0;
      if (farOk) {
        for (let i = 0; i < parts; i++) for (let j = 1, n = x.sketch_fills!(i); j <= n; j++) { x.sketch_part!(i, j); yield 0; }
        farOk = !!x.far_begin!(w.farWide, w.exact);
        if (farOk) while (x.far_step!()) yield 0;
      }
      if (!farOk) return [];
    } else {
      x.cheap_begin!(1e29);
      for (let steps = 0; !x.cheap!(1e5) && steps < 2.5e7 && !late(); steps += 1e5) yield 0;
    }
    const n = x.finish_results!();
    m.u32(x.kept!(Math.min(8, kept.length)), 8).set(kept.slice(0, 8));
    if (!x.read_begin!()) return [];
    for (let i = 0; i < n; ) { i = x.read_some!(i, i + (this.left > 24 ? 60 : 300)); yield 0; }

    const found = new Map<string, Best>();
    const add = (ids: number[], cost: number, read: number) => {
      const key = ids.map((i) => m.setOf(i)).sort((a, b) => a - b).join();
      const old = found.get(key);
      if (!old || cost < old.cost) found.set(key, { ids, cost, read });
    };
    { // what the first search found, each in the order that reads best
      const size = x.found_size!() / 4;
      const u = m.u32(x.found!(), n * size).slice();
      const f = m.f32(x.found!(), n * size).slice();
      const says = m.f32(x.said_costs!(), n).slice();
      const line = x.said_size!();
      const order = m.u8(x.said_order!(), n * line).slice();
      for (let i = 0; i < n; i++) {
        const raw = kept.slice();
        for (let q = 0; q < u[i * size + 2]!; q++) raw.push(x.item_id!(u[i * size + 3 + q]!));
        add(raw.map((_, q) => raw[order[i * line + q]!]!), f[i * size]! + w.read * says[i]!, says[i]!);
      }
    }
    // Then whole sentences, a word at a time. A long text is gone over more than once: the words that came up most are
    // made dearer each time, so that the next answers say something else.
    const wide = Math.max(160, Math.min(far ? w.wideFar : w.wide, Math.round(1.2e7 / this.fit)));
    const dearer = new Map<number, number>();
    const rounds = far ? w.rounds : 1;
    if (this.left > 6 && kept.length < 9) {
      for (let r = 0, work = 0; r < rounds && work < 90; r++) {
        if (!x.talk_begin!(wide, w.read, w.told, far ? 1 : 0)) break;
        while (x.talk_step!()) { work++; yield 0; }
        const many = x.told_many!();
        const size = x.told_size!() / 4;
        const f = m.f32(x.told!(), many * size).slice();
        const u = m.u32(x.told!(), many * size).slice();
        const round: { items: number[]; cost: number }[] = [];
        const prices = m.f32(x.prices!(), m.book.size + NUMERALS);
        for (let i = 0; i < many; i++) {
          const items = [...u.subarray(i * size + 3, i * size + 3 + u[i * size + 2]!)];
          const ids = items.map((it) => x.item_id!(it));
          const cost = f[i * size]! - items.reduce((s, it) => s + (dearer.get(it) ?? 0), 0);
          add([...kept, ...ids], cost, (cost - ids.reduce((s, id) => s + prices[id]!, 0)) / w.read);
          round.push({ items, cost });
        }
        if (r + 1 === rounds || late()) break;
        const top = round.sort((a, b) => a.cost - b.cost).slice(0, 60);
        const often = new Map<number, number>();
        for (const l of top) for (const it of new Set(l.items)) often.set(it, (often.get(it) ?? 0) + 1);
        for (const [it, c] of often) {
          const share = c / top.length;
          const id = x.item_id!(it);
          const long = m.book.off[id + 1]! - m.book.off[id]!;
          if (share < 0.12 || long < 3) continue;
          const more = w.tax * Math.min(1, share * 2) * (long > 3 ? 1 : 0.5);
          dearer.set(it, (dearer.get(it) ?? 0) + more);
          x.tax!(it, more);
        }
      }
    }
    return this.#rank([...found.values()], most, w);
  }

  #read(ids: readonly number[]): { ids: number[]; cost: number } {
    const { x } = this.#m;
    if (ids.length > 14) return { ids: ids.slice(), cost: 20 };
    this.#m.u32(x.row!(), 32).set(ids);
    const cost = x.read_row!(ids.length);
    return { ids: [...this.#m.u32(x.row!(), ids.length)], cost };
  }
  /** Words in the order that reads best, and what the line costs to read, its words' own prices among it. Lower is better. */
  reading(ids: readonly number[]): { ids: number[]; cost: number } {
    const { ids: said, cost } = this.#read(ids);
    const w = WEIGH;
    return { ids: said, cost: w.read * cost + said.reduce((sum, id) => sum + w.word + w.price * this.#m.priceOf(id), 0) };
  }
  /** Puts words in the order that reads best. */
  order(ids: readonly number[]): number[] { return this.#read(ids).ids; }

  #rank(all: Best[], most: number, w: typeof WEIGH): Best[] {
    const m = this.#m;
    // Saying the text back, or most of it, is not saying something else.
    const mine = new Set(this.ask.text.split(' ').filter((t) => t.length > 3).map((t) => m.find(t)).filter((id) => id >= 0 && !this.kept.includes(id)));
    const out: Best[] = [];
    for (const b of all) {
      if (this.isText(b.ids)) {
        // The text's own row, under its other spelling if it has one.
        if (this.ownDropped || !this.own?.swap) continue;
        const swap = this.own.swap;
        const ids = b.ids.slice();
        const at = ids.findIndex((i) => m.setOf(i) === swap.at);
        ids[at] = swap.to;
        out.push({ ids, cost: b.cost + 1, read: b.read });
        continue;
      }
      out.push({ ...b, cost: b.cost + w.own * b.ids.filter((i) => mine.has(i)).length });
    }
    out.sort((a, b) => a.cost - b.cost);
    // The first page should not say the same thing over and over: a word costs more each time it comes back.
    const long = (i: number) => m.book.off[i + 1]! - m.book.off[i]!;
    const weight = (i: number) => (long(i) > 3 ? 1 : long(i) > 2 ? 0.4 : 0.12);
    const pool = out.slice(0, Math.max(most, 1500));
    const taken = new Uint8Array(pool.length);
    const used = new Map<number, number>();
    const first: Best[] = [];
    for (let r = 0; r < Math.min(60, pool.length); r++) {
      let k = -1;
      let low = Infinity;
      for (let i = 0; i < pool.length; i++) {
        if (taken[i]) continue;
        const c = pool[i]!.cost;
        if (c >= low) break;
        let e = c;
        for (const id of pool[i]!.ids) if (!this.kept.includes(id)) e += (used.get(id) ?? 0) * weight(id) * w.repeat;
        if (e < low) { low = e; k = i; }
      }
      if (k < 0) break;
      taken[k] = 1;
      first.push(pool[k]!);
      for (const id of pool[k]!.ids) used.set(id, Math.min(2.5, (used.get(id) ?? 0) + 1));
    }
    return [...first, ...pool.filter((_, i) => !taken[i])].slice(0, most);
  }
}

export function question(m: Magna, ask: Ask): Question {
  const numerals = numeralsOf(m, ask);
  return new Question(m, ask, numerals);
}

/** Every numeral the text's digits make, each written in the order the text has them. */
function numeralsOf(m: Magna, ask: Ask): string[] {
  if (!(ask.kinds & NUMERALS_BIT)) return [];
  const digits = [...ask.text].filter((c) => c >= '0' && c <= '9');
  const each = new Map<string, number>();
  for (const d of digits) each.set(d, (each.get(d) ?? 0) + 1);
  let many = 1;
  for (const n of each.values()) many *= n + 1;
  if (many - 1 > NUMERALS) throw new QuestionError(`the digits make more than ${NUMERALS} numerals`);
  const out: string[] = [];
  for (let k = 1; k < many; k++) {
    const left = new Map<string, number>();
    let rest = k;
    for (const [d, n] of each) { left.set(d, rest % (n + 1)); rest = Math.floor(rest / (n + 1)); }
    let s = '';
    for (const d of digits) if (left.get(d)! > 0) { s += d; left.set(d, left.get(d)! - 1); }
    const listed = m.find(s);
    if (listed < 0 || !m.inScope(listed, ask.tier, ask.kinds)) out.push(s);
  }
  return out;
}

/** Runs a pausing piece of work straight through. */
export function finish<T>(g: Generator<number, T>): T {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
