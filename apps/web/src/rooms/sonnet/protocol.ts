import type { Ending, Given, Line } from './lines.ts';

/** One worker reads the dictionary and says what a title gives; then all of them write lines from that. */
export type Job =
  | { readonly k: 'title'; readonly text: string }
  | { readonly k: 'given'; readonly given: Given }
  | { readonly k: 'lines'; readonly ending: string; readonly most: number; readonly width: number; readonly noise: number; readonly seed: number };

export type Read = { readonly given: Given; readonly rhymes: readonly (readonly Ending[])[] };
export type Reply = { readonly id: number } & ({ readonly read: Read } | { readonly lines: readonly Line[] } | { readonly ok: true } | { readonly failed: string });
