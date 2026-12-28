/** What the page asks the engine, and what comes back. */
export type Job =
  | { readonly k: 'read'; readonly text: string }
  | { readonly k: 'word'; readonly at: number }
  | { readonly k: 'best'; readonly text: string }
  /** The way down the list to a place in it. */
  | { readonly k: 'way'; readonly text: string; readonly at: string };

export type Said = {
  readonly k: 'read';
  readonly letters: string;
  /** For every word from A to Z, why it is out: 0 to 25 for a letter the text has none of, or one of the numbers below. */
  readonly why: Uint8Array;
  /** How many are out for each. */
  readonly out: readonly number[];
  /** One word for each set of letters that fits, the best known first. */
  readonly words: readonly string[];
  /** The exact total, or null for a text with too many letters to count exactly. */
  readonly total: string | null;
  /** Whether the text is itself one of the ways, and is left out of the total. */
  readonly own: boolean;
  readonly about: number | null;
  /** How long the engine took to count, in milliseconds. */
  readonly ms: number;
};
export const MANY = 26;
export const RARER = 27;
export const FITS = 28;

export type Step = { readonly word: string; readonly from: number; readonly to: number };
export type Rung = { readonly steps: readonly Step[]; readonly chosen: number; readonly ways: string };
export type Best = { readonly words: readonly string[]; readonly rare: number; readonly odd: number };
export type Answer = Said | { readonly k: 'word'; readonly word: string } | { readonly k: 'best'; readonly best: readonly Best[]; readonly ms: number } | { readonly k: 'way'; readonly rungs: readonly Rung[]; readonly words: readonly string[] };
export type Reply = { readonly id: number; readonly answer: Answer } | { readonly id: number; readonly failed: string };
