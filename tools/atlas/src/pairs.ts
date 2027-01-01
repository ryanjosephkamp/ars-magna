/** Every way to split a set of letters into two others that are both words. */

/** Rare letters first, so that a branch no word can follow ends early. */
const ORDER = 'qjxzwkvfybhgmpudclotnrasie';
const RANK = new Uint8Array(128);
[...ORDER].forEach((c, i) => (RANK[c.charCodeAt(0)] = i));

const countsOf = (letters: string): Uint8Array => {
  const n = new Uint8Array(26);
  for (let i = 0; i < letters.length; i++) n[RANK[letters.charCodeAt(i)]!]!++;
  return n;
};

/** Finds, for a set of letters, the sets that fit inside it. Sets are numbered in the order given. */
export class Trie {
  #child = new Int32Array(26 * 1024);
  #ends = new Int32Array(1024).fill(-1);
  #size = 1;
  readonly #byKey = new Map<string, number>();

  constructor(sets: readonly string[]) {
    sets.forEach((letters, id) => {
      const counts = countsOf(letters);
      this.#byKey.set(counts.join(), id);
      let at = 0;
      for (let c = 0; c < 26; c++) {
        for (let k = 0; k < counts[c]!; k++) {
          let next = this.#child[at * 26 + c]!;
          if (next === 0) {
            next = this.#size++;
            if (next >= this.#ends.length) this.#grow();
            this.#child[at * 26 + c] = next;
          }
          at = next;
        }
      }
      this.#ends[at] = id;
    });
  }

  #grow(): void {
    const child = new Int32Array(this.#child.length * 2);
    child.set(this.#child);
    const ends = new Int32Array(this.#ends.length * 2).fill(-1);
    ends.set(this.#ends);
    this.#child = child;
    this.#ends = ends;
  }

  /** The pairs of sets that make up `letters` between them, each once, the lower number first. */
  splits(letters: string): [number, number][] {
    const left = countsOf(letters);
    const total = letters.length;
    const out: [number, number][] = [];
    const walk = (node: number, from: number, used: number): void => {
      const id = this.#ends[node]!;
      if (id >= 0 && used < total) {
        const other = this.#byKey.get(left.join());
        if (other !== undefined && other >= id) out.push([id, other]);
      }
      for (let c = from; c < 26; c++) {
        if (left[c] === 0) continue;
        const next = this.#child[node * 26 + c]!;
        if (next === 0) continue;
        left[c]!--;
        walk(next, c, used + 1);
        left[c]!++;
      }
    };
    walk(0, 0, 0);
    return out;
  }
}
