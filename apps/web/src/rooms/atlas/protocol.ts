export type Relation = 'same-sense' | 'defines';
export type Kin = { readonly a: string; readonly b: string; readonly relation: Relation; readonly form: '' | 'spelling' | 'root'; readonly gloss: string };
export type Clue = { readonly first: string; readonly second: string; readonly clue: string };

export type Summary = {
  readonly words: number;
  readonly two: number;
  readonly families: number;
  /** The checked words, A to Z, one to a line. */
  readonly list: string;
  readonly counts: Int32Array;
  readonly common: Uint8Array;
};

export type Same = { readonly entry: string; readonly name: boolean; readonly checked: boolean; readonly kin: Kin | null };
export type Two = { readonly first: string; readonly second: string; readonly cost: number; readonly clue: string | null };
export type Steps = { readonly letter: string; readonly words: readonly string[] };
export type Found = {
  readonly text: string;
  /** The text, when it is one of the checked words. */
  readonly word: string | null;
  readonly same: readonly Same[];
  readonly two: readonly Two[];
  readonly more: readonly Steps[];
  readonly less: readonly Steps[];
};

export type Table = 'two' | 'one' | 'more' | 'words';
export type Order = 'best' | 'most' | 'longest' | 'a-z';
export type Spec = {
  readonly table: Table;
  readonly min: number;
  readonly max: number;
  readonly has: string;
  readonly starts: string;
  readonly ends: string;
  /** One of the two words, for two-word anagrams. */
  readonly using: string;
  readonly common: boolean;
  readonly uncut: boolean;
  readonly clue: boolean;
  readonly alone: boolean;
  readonly order: Order;
};
export type Column = string;
export type List = { readonly n: number; readonly columns: readonly Column[]; readonly rows: readonly (readonly string[])[] };
export type Chain = { readonly everyday: boolean; readonly words: readonly string[] };
export type Question = 'kin' | 'phrases' | 'ladders';

export type Job =
  | { readonly k: 'open' }
  | { readonly k: 'look'; readonly text: string }
  | { readonly k: 'ask'; readonly question: Question }
  | { readonly k: 'compose'; readonly spec: Spec; readonly most: number }
  | { readonly k: 'connect'; readonly from: string; readonly to: string };
export type Answers = {
  open: Summary;
  look: Found | null;
  ask: List;
  compose: List;
  connect: Chain | { readonly lost: string };
};
export type Reply = { readonly id: number } & ({ readonly part: number } | { readonly answer: Answers[keyof Answers] } | { readonly failed: string });
