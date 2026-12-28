/**
 * Two ways to find anagrams without the table, each doing the real work a step at a time.
 * `Orders` puts the letters in every order there is and looks in each for a row of words.
 * `Lister` builds the anagrams one by one, a word at a time, and turns back when the letters left have no word.
 */
export type Runner = { /** Goes on for about this many steps, and says whether it is through. */ run(steps: number): boolean; done: number };

export class Orders implements Runner {
  done = 0;
  readonly #row: number[];
  readonly #reach: Uint8Array;
  readonly #next: Int32Array;
  readonly #end: Uint8Array;
  constructor(letters: string, words: readonly string[]) {
    this.#row = [...letters].sort().map((c) => c.charCodeAt(0) - 97);
    this.#reach = new Uint8Array(letters.length + 1);
    // The words as a tree: 26 branches at every letter.
    const room = words.reduce((n, w) => n + w.length, 1);
    this.#next = new Int32Array(room * 26);
    this.#end = new Uint8Array(room);
    let made = 1;
    for (const w of words) {
      let at = 0;
      for (const c of w) at = this.#next[at * 26 + c.charCodeAt(0) - 97] ||= made++;
      this.#end[at] = 1;
    }
  }
  run(steps: number): boolean {
    const row = this.#row;
    const reach = this.#reach;
    const next = this.#next;
    const n = row.length;
    for (let s = 0; s < steps; s++) {
      reach.fill(0);
      reach[0] = 1;
      for (let i = 0; i < n; i++) {
        if (!reach[i]) continue;
        for (let j = i, at = 0; j < n && (at = next[at * 26 + row[j]!]!) > 0; j++) if (this.#end[at]) reach[j + 1] = 1;
      }
      this.done++;
      // The next order, as a dictionary would have it.
      let i = n - 2;
      while (i >= 0 && row[i]! >= row[i + 1]!) i--;
      if (i < 0) return true;
      let j = n - 1;
      while (row[j]! <= row[i]!) j--;
      let t = row[i]!; row[i] = row[j]!; row[j] = t; // prettier-ignore
      for (let a = i + 1, b = n - 1; a < b; a++, b--) { t = row[a]!; row[a] = row[b]!; row[b] = t; }
    }
    return false;
  }
}

export class Lister implements Runner {
  done = 0;
  readonly #left: number[];
  readonly #takes: number[][];
  readonly #holds: number[][];
  /** Where each level stands: the letter it is choosing a word for, and which word it tries next. */
  readonly #letter: number[] = [0];
  readonly #at: number[] = [0];
  readonly #took: number[] = [];
  constructor(letters: string, words: readonly string[]) {
    const all = [...letters];
    const often = (c: string) => words.filter((w) => w.includes(c)).length;
    const kinds = [...new Set(all)].map((c) => [c, often(c)] as const).sort((a, b) => a[1] - b[1]).map(([c]) => c);
    this.#left = kinds.map((c) => all.filter((d) => d === c).length);
    this.#takes = words.map((w) => kinds.map((c) => [...w].filter((d) => d === c).length));
    // A word is tried only for the first letter it holds, so no set of words comes up twice.
    this.#holds = kinds.map((_, d) => this.#takes.flatMap((t, i) => (t[d]! > 0 && t.slice(0, d).every((n) => n === 0) ? [i] : [])));
  }
  run(steps: number): boolean {
    const left = this.#left;
    const kinds = left.length;
    const letter = this.#letter;
    const at = this.#at;
    for (let s = 0; s < steps; s++) {
      const top = letter.length - 1;
      if (top < 0) return true;
      const d = letter[top]!;
      const pool = this.#holds[d]!;
      let took = -1;
      while (at[top]! < pool.length) {
        const t = this.#takes[pool[at[top]!]!]!;
        let e = d;
        while (e < kinds && t[e]! <= left[e]!) e++;
        if (e === kinds) { took = pool[at[top]!]!; break; }
        at[top]!++;
      }
      if (took >= 0) {
        const t = this.#takes[took]!;
        for (let e = d; e < kinds; e++) left[e]! -= t[e]!;
        let next = d;
        while (next < kinds && left[next] === 0) next++;
        if (next < kinds) {
          this.#took.push(took);
          letter.push(next);
          at.push(next === d ? at[top]! : 0);
          continue;
        }
        this.done++;
        for (let e = d; e < kinds; e++) left[e]! += t[e]!;
        at[top]!++;
        continue;
      }
      letter.pop();
      at.pop();
      if (top === 0) return true;
      const t = this.#takes[this.#took.pop()!]!;
      for (let e = 0; e < kinds; e++) left[e]! += t[e]!;
      at[top - 1]!++;
    }
    return false;
  }
}

/** How many orders the letters have. */
export function orders(letters: string): bigint {
  let n = 1n;
  const seen = new Map<string, bigint>();
  [...letters].forEach((c, i) => {
    const k = (seen.get(c) ?? 0n) + 1n;
    seen.set(c, k);
    n = (n * BigInt(i + 1)) / k;
  });
  return n;
}
