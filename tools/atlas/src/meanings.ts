/**
 * Whether two words have to do with each other, going by WordNet's definitions alone: they share a sense, or one is
 * used to define the other. A dictionary says so or it does not; nothing here is scored or guessed.
 */
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { ROOT } from './sources.ts';

type Sense = readonly [pos: string, gloss: string, base?: string];
export type Relation = 'same-sense' | 'defines';

/** Words a definition cannot do without, which say nothing about what it defines. */
const PLAIN = new Set(
  'a about above after all also an and another any are as at away be because been being between body both but by can cause certain character come done down each especially etc everything few for from genus get give given go good group had has have having he her him his how if in into involving is it its just kind large less like little make made making man many marked means member more most much new no non not of off on one only or order other out over part person people place quality relating same she small so some someone something state such than that the their them then there these they thing things this those three through time to too two under up upon use used usually various very was way well were what when where which while who whom whose with within without woman you your'.split(
    ' ',
  ),
);

export class Meanings {
  readonly #senses = new Map<string, readonly Sense[]>();

  static async read(): Promise<Meanings> {
    const m = new Meanings();
    const folder = resolve(ROOT, 'apps/web/public/defs');
    for (const name of await readdir(folder)) {
      if (!/^\d+\.json$/.test(name)) continue;
      const { d = {} } = JSON.parse(await readFile(resolve(folder, name), 'utf8')) as { d?: Record<string, Sense[]> };
      for (const [word, senses] of Object.entries(d)) m.#senses.set(word, senses);
    }
    return m;
  }

  of(word: string): readonly Sense[] {
    return this.#senses.get(word) ?? [];
  }

  readonly #kept = new Map<string, { bases: Set<string>; used: Map<string, string> }>();

  #about(word: string): { bases: Set<string>; used: Map<string, string> } {
    let kept = this.#kept.get(word);
    if (!kept) this.#kept.set(word, (kept = { bases: this.#bases(word), used: this.#used(word) }));
    return kept;
  }

  /** The words a word is a form of, itself among them. */
  #bases(word: string): Set<string> {
    return new Set([word, ...this.of(word).flatMap(([, , base]) => (base ? [base] : []))]);
  }

  /** The words the definitions of a word use, examples left out. */
  #used(word: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const [, gloss] of this.of(word)) for (const w of gloss.toLowerCase().match(/[a-z]+/g) ?? []) if (!out.has(w)) out.set(w, gloss);
    return out;
  }

  /** How `a` and `b` have to do with each other, and the definition that says so; null when no definition does. */
  between(a: string, b: string): { relation: Relation; gloss: string } | null {
    const [{ bases: as, used: byA }, { bases: bs, used: byB }] = [this.#about(a), this.#about(b)];
    // Two forms of one word are no news.
    for (const x of as) if (bs.has(x)) return null;
    for (const [pos, gloss] of this.of(a)) if (this.of(b).some(([p, g]) => p === pos && g === gloss)) return { relation: 'same-sense', gloss };
    for (const [used, others] of [[byA, bs], [byB, as]] as const) {
      for (const other of others) if (other.length > 2 && !PLAIN.has(other) && used.has(other)) return { relation: 'defines', gloss: used.get(other)! };
    }
    return null;
  }
}
