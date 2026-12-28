/** Works out every table of the atlas from its sources. */
import { finish, question, type Magna, type Question } from '@ars-magna/engine/magna';

import { lettersOf, type Entry } from './entries.ts';
import type { Meanings, Relation } from './meanings.ts';
import { Trie } from './pairs.ts';

export type Word = { readonly word: string; readonly id: number; readonly set: number; readonly common: boolean; readonly entry: Entry };
export type Family = { readonly letters: string; readonly entries: readonly Entry[]; readonly orders: number };
export type Kin = { readonly a: string; readonly b: string; readonly relation: Relation; readonly spelling: boolean; readonly root: boolean; readonly gloss: string };
export type Step = { readonly from: number; readonly letter: string; readonly to: number };

export class Atlas {
  readonly entries: readonly Entry[];
  /** The checked words, A to Z. */
  readonly words: readonly Word[] = [];
  /** Every set of letters the checked words have, shortest first, and the words of each. */
  readonly sets: readonly string[];
  readonly wordsOf: readonly (readonly number[])[];
  /** For each set, the pairs of sets that make it up. */
  readonly splits: readonly (readonly [number, number])[][];
  readonly #setOf: ReadonlyMap<string, number>;
  readonly #m: Magna;
  /** Any question will do to ask how a line reads. */
  readonly #reader: Question;

  constructor(entries: readonly Entry[], m: Magna) {
    this.entries = entries;
    this.#m = m;
    this.#reader = question(m, { text: 'a', tier: 'common', kinds: 0, min: 1, max: 0, include: [], exclude: [] });
    const checked = entries.filter((e) => e.checked);
    this.sets = [...new Set(checked.map((e) => e.letters))].sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    this.#setOf = new Map(this.sets.map((s, i) => [s, i]));
    this.words = checked.map((entry) => {
      const id = m.find(entry.entry);
      return { word: entry.entry, id, set: this.#setOf.get(entry.letters)!, common: m.inScope(id, 'common', 0), entry };
    });
    const of: number[][] = this.sets.map(() => []);
    this.words.forEach((w, i) => of[w.set]!.push(i));
    this.wordsOf = of;
    const trie = new Trie(this.sets);
    this.splits = this.sets.map((s) => trie.splits(s));
  }

  /** The two-word anagrams of a set of letters, each in the order that reads better, the best first. */
  phrases(set: number): { first: number; second: number; cost: number }[] {
    const out: { first: number; second: number; cost: number }[] = [];
    const byId = new Map<number, number>();
    for (const [a, b] of this.splits[set]!) {
      const [as, bs] = [this.wordsOf[a]!, this.wordsOf[b]!];
      as.forEach((x, i) => {
        for (const y of a === b ? as.slice(i) : bs) {
          const ids = [this.words[x]!.id, this.words[y]!.id];
          byId.set(ids[0]!, x).set(ids[1]!, y);
          const said = this.#reader.reading(ids);
          out.push({ first: byId.get(said.ids[0]!)!, second: byId.get(said.ids[1]!)!, cost: Math.round(said.cost * 100) / 100 });
        }
      });
    }
    const w = this.words;
    return out.sort((p, q) => p.cost - q.cost || w[p.first]!.word.localeCompare(w[q.first]!.word, 'en') || w[p.second]!.word.localeCompare(w[q.second]!.word, 'en'));
  }

  /** How many anagrams of any number of words a word has, as the site counts them with its Common dictionary. */
  all(word: string): bigint | null {
    const q = question(this.#m, { text: word, tier: 'common', kinds: 0, min: 2, max: 0, include: [], exclude: [] });
    const count = finish(q.counting(6e9, 2e7));
    return count.kind === 'exact' ? count.n : null;
  }

  /** Every way from one set of letters to another by adding a letter. */
  *steps(): Generator<Step> {
    for (let to = 0; to < this.sets.length; to++) {
      const letters = this.sets[to]!;
      for (let k = 0; k < letters.length; k++) {
        if (k > 0 && letters[k] === letters[k - 1]) continue;
        const from = this.#setOf.get(letters.slice(0, k) + letters.slice(k + 1));
        if (from !== undefined) yield { from, letter: letters[k]!, to };
      }
    }
  }

  /** The entries that share their letters, where at least two put them in a truly different order. */
  families(): Family[] {
    const by = new Map<string, Entry[]>();
    for (const e of this.entries) {
      const group = by.get(e.letters);
      if (group) group.push(e);
      else by.set(e.letters, [e]);
    }
    const out: Family[] = [];
    for (const [letters, entries] of by) {
      if (entries.length < 2) continue;
      // Swapping whole words around, or writing a word with a space or a mark in it, is not an anagram.
      const orders = new Set<string>();
      const seen = new Set<string>();
      for (const e of entries) {
        const swapped = e.entry.split(/[ -]/).map((w) => [...w].filter((c) => /[\p{L}\p{M}]/u.test(c)).join('')).sort().join(' ');
        if (!seen.has(e.spelled) && !seen.has(swapped)) orders.add(e.spelled);
        seen.add(e.spelled).add(swapped);
      }
      if (orders.size > 1) out.push({ letters, entries, orders: orders.size });
    }
    return out.sort((a, b) => a.letters.length - b.letters.length || (a.letters < b.letters ? -1 : 1));
  }

  /** The one-word anagrams that have to do with each other. */
  kin(meanings: Meanings): Kin[] {
    const out: Kin[] = [];
    for (const group of this.wordsOf) {
      group.forEach((x, i) => {
        for (const y of group.slice(i + 1)) {
          const [a, b] = [this.words[x]!.word, this.words[y]!.word];
          const found = meanings.between(a, b);
          if (found) out.push({ a, b, ...found, spelling: found.relation === 'same-sense' && isMoved(a, b), root: sharedStart(a, b) >= Math.min(5, a.length - 2) });
        }
      });
    }
    return out.sort((p, q) => (p.a < q.a ? -1 : p.a > q.a ? 1 : p.b < q.b ? -1 : 1));
  }
}

const sharedStart = (a: string, b: string): number => {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n;
};

/** Whether one word becomes the other by moving a single letter, as theater does to theatre. */
export function isMoved(a: string, b: string): boolean {
  for (let i = 0; i < a.length; i++) {
    const rest = a.slice(0, i) + a.slice(i + 1);
    for (let j = 0; j <= rest.length; j++) if (rest.slice(0, j) + a[i]! + rest.slice(j) === b) return a !== b;
  }
  return false;
}

export { lettersOf };

const shared = (a: string, b: string): number => {
  let most = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let n = 0;
      while (i + n < a.length && a[i + n] === b[j + n]) n++;
      if (n > most) most = n;
    }
  }
  return most;
};

/** The word of a phrase that has to do with the word it is an anagram of, where that is not plain from its spelling. */
export function clueOf(meanings: Meanings, word: string, phrase: readonly string[]): string | null {
  return phrase.find((part) => part.length > 3 && shared(word, part) < 4 && shared(word, part) < part.length && meanings.between(word, part)) ?? null;
}
