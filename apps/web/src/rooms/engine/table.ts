/**
 * The table the engine counts with, small enough to draw. It has one box for every handful of letters that can be left of
 * a text, and a box holds how many sets of words spell exactly those letters. The words go by one at a time, and each
 * adds to every box what the box without that word has, which is the way the ways to make change are counted.
 */

/** Letters from the ones English uses least to the ones it uses most: the order the engine takes them in. */
const RARE = 'qjzxvkwyfbghmpduclsntoirae';

export type Word = {
  readonly word: string;
  /** How far down the table taking the word goes. */
  readonly code: number;
  /** How many of each of the text's letters it takes. */
  readonly takes: readonly number[];
};

const tally = (s: string): Map<string, number> => {
  const out = new Map<string, number>();
  for (const c of s) out.set(c, (out.get(c) ?? 0) + 1);
  return out;
};

/** How many boxes a text's table has: one more than the times each letter is used, all multiplied. */
export const boxes = (letters: string): number => [...tally(letters).values()].reduce((n, c) => n * (c + 1), 1);

export class Table {
  readonly letters: readonly string[];
  readonly most: readonly number[];
  readonly stride: readonly number[];
  readonly size: number;
  readonly ways: Float64Array;
  readonly words: readonly Word[];
  /** How many of the words have gone by. */
  done = 0;

  constructor(text: string, words: readonly string[]) {
    const count = tally(text);
    this.letters = [...count.keys()].sort((a, b) => RARE.indexOf(a) - RARE.indexOf(b));
    this.most = this.letters.map((c) => count.get(c)!);
    const stride: number[] = [];
    let size = 1;
    for (let d = this.letters.length - 1; d >= 0; d--) {
      stride[d] = size;
      size *= this.most[d]! + 1;
    }
    this.stride = stride;
    this.size = size;
    this.ways = new Float64Array(size);
    this.ways[0] = 1;
    this.words = words.map((word) => {
      const has = tally(word);
      const takes = this.letters.map((c) => has.get(c) ?? 0);
      return { word, takes, code: takes.reduce((s, n, d) => s + n * stride[d]!, 0) };
    });
  }

  /** The letters a box stands for, as how many there are of each. */
  handful(box: number): number[] {
    return this.stride.map((s, d) => Math.floor(box / s) % (this.most[d]! + 1));
  }
  spell(box: number): string {
    return this.handful(box).map((n, d) => this.letters[d]!.repeat(n)).join('');
  }

  /** Every box that has what the word takes, by the box it leaves, from the fewest letters up. */
  #under(word: Word): Uint32Array {
    const room = this.most.map((n, d) => n - word.takes[d]!);
    if (room.some((n) => n < 0)) return new Uint32Array(0);
    const out = new Uint32Array(room.reduce((n, r) => n * (r + 1), 1));
    const at = room.map(() => 0);
    for (let i = 0, box = 0; i < out.length; i++) {
      out[i] = box;
      for (let d = room.length - 1; d >= 0; d--) {
        if (at[d]! < room[d]!) { at[d]!++; box += this.stride[d]!; break; }
        box -= at[d]! * this.stride[d]!;
        at[d] = 0;
      }
    }
    return out;
  }

  /** Lets the next word go by. Returns the boxes it added something to. */
  next(): number[] {
    const word = this.words[this.done];
    if (!word) return [];
    this.done++;
    const changed: number[] = [];
    for (const box of this.#under(word)) {
      const more = this.ways[box]!;
      if (more > 0) { this.ways[box + word.code]! += more; changed.push(box + word.code); }
    }
    return changed;
  }
  /** Takes the last word back out. */
  back(): void {
    if (this.done === 0) return;
    const word = this.words[--this.done]!;
    const under = this.#under(word);
    for (let i = under.length - 1; i >= 0; i--) this.ways[under[i]! + word.code]! -= this.ways[under[i]!]!;
  }

  /** The first few of the ways a box holds, by the words that have gone by. */
  some(box: number, most: number): string[][] {
    const out: string[][] = [];
    const row: string[] = [];
    const go = (left: number[], from: number) => {
      if (left.every((n) => n === 0)) { out.push([...row]); return; }
      for (let i = from; i < this.done && out.length < most; i++) {
        const w = this.words[i]!;
        if (w.takes.some((n, d) => n > left[d]!)) continue;
        row.push(w.word);
        go(left.map((n, d) => n - w.takes[d]!), i);
        row.pop();
      }
    };
    if (this.ways[box]! > 0) go(this.handful(box), 0);
    return out;
  }
}

/** How the boxes are laid out: some letters across and the rest down, so the table is about as wide as asked. */
export type Plan = { readonly cols: number; readonly rows: number; readonly place: Uint32Array; readonly at: Uint32Array };
export function layout(table: Table, wide: number): Plan {
  const across: number[] = [];
  const down: number[] = [];
  let [cols, rows] = [1, 1];
  for (let d = table.letters.length - 1; d >= 0; d--) {
    if (cols <= rows * wide) { across.unshift(d); cols *= table.most[d]! + 1; }
    else { down.unshift(d); rows *= table.most[d]! + 1; }
  }
  const place = new Uint32Array(table.size);
  const at = new Uint32Array(table.size);
  for (let box = 0; box < table.size; box++) {
    const has = table.handful(box);
    const spot = down.reduce((n, d) => n * (table.most[d]! + 1) + has[d]!, 0) * cols + across.reduce((n, d) => n * (table.most[d]! + 1) + has[d]!, 0);
    place[box] = spot;
    at[spot] = box;
  }
  return { cols, rows, place, at };
}
