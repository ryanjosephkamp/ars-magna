/**
 * Where each letter of a line goes. Every anagram of a text has the same letters, so every line has the same width of
 * letters and differs only in its gaps; the difference is shared out, and all the lines come out equally long.
 */
import { alphabet } from './letters.ts';

export const GAP = 0.66;
/** Room for an apostrophe inside a word. */
const TICK = 0.14;

const code = (c: string) => c.charCodeAt(0) - 97;

/** A text's strands: one for each letter, in the order typed, and where the nth of each letter is among them. */
export type Text = {
  readonly words: readonly string[];
  readonly letters: readonly number[];
  readonly slot: readonly (readonly number[])[];
  readonly wide: number;
};

export function textOf(words: readonly string[]): Text {
  const letters: number[] = [];
  const slot: number[][] = Array.from({ length: 26 }, () => []);
  for (const word of words)
    for (const c of word) {
      const k = code(c);
      if (k < 0 || k > 25) continue;
      slot[k]!.push(letters.length);
      letters.push(k);
    }
  return { words, letters, slot, wide: letters.reduce((w, k) => w + alphabet[k]!.advance, 0) };
}

type Item = { k: number; strand: number; advance: number };
type Word = { items: Item[]; width: number };

/** Breaks words into rows no wider than `most`, in letter sizes. */
function rowsOf(words: Word[], most: number): Word[][] {
  const out: Word[][] = [[]];
  let at = 0;
  for (const w of words) {
    if (out.at(-1)!.length && at + w.width + GAP > most + 1e-6) {
      out.push([]);
      at = 0;
    }
    at += w.width + (out.at(-1)!.length ? GAP : 0);
    out.at(-1)!.push(w);
  }
  return out;
}

export type Fit = { size: number; units: number; rows: number };

/** A letter size such that lines fit across `width`, in as few rows as reads well. */
export function measure(wide: number, count: number, width: number, most: number, least: number, gaps: number): Fit {
  const units = wide + gaps * GAP;
  const one = width / units;
  if (one >= least || count < 2) return { size: Math.min(most, one), units: Math.max(units, 1), rows: 1 };
  const deep = Math.ceil(least / one + 0.12);
  const each = units / deep + 2.2;
  return { size: Math.min(most, width / each), units: each, rows: deep };
}

export type Placed = {
  /** For each strand, the middle of its letter in letter sizes, and the row it is on. */
  readonly x: Float32Array;
  readonly row: Uint8Array;
  readonly rows: number;
  /** The strands an apostrophe follows. */
  readonly ticks: readonly number[];
  readonly scale: number;
};

/**
 * Places a line of words. A line with so many gaps that it would need more than `most` rows is drawn a little smaller:
 * `scale`.
 */
export function place(text: Text, words: readonly string[], units: number, most: number): Placed {
  const used = new Array<number>(26).fill(0);
  const ticks: number[] = [];
  const list = words.map((word): Word => {
    const items: Item[] = [];
    let width = 0;
    for (const c of word) {
      const k = code(c);
      const last = items.at(-1);
      if (k < 0 || k > 25) {
        if (c === "'" && last) {
          ticks.push(last.strand);
          last.advance += TICK;
          width += TICK;
        }
        continue;
      }
      const { advance } = alphabet[k]!;
      items.push({ k, strand: text.slot[k]![used[k]!++] ?? -1, advance });
      width += advance;
    }
    return { items, width };
  });
  let scale = 1;
  let rows = rowsOf(list, units + 0.45);
  while (rows.length > most && scale > 0.4) {
    scale *= 0.97;
    rows = rowsOf(list, units / scale);
  }
  const x = new Float32Array(text.letters.length);
  const row = new Uint8Array(text.letters.length);
  const full = units / scale;
  rows.forEach((line, r) => {
    const letters = line.reduce((s, w) => s + w.items.length, 0);
    const wide = line.reduce((s, w) => s + w.width, 0);
    const gaps = line.length - 1;
    let slack = Math.max(0, full - wide - gaps * GAP);
    if (rows.length > 1 && r === rows.length - 1) slack = Math.min(slack, 1.2);
    const gap = gaps ? Math.min(slack / gaps, 0.42) : 0;
    const track = letters > 1 ? Math.min((slack - gap * gaps) / (letters - 1), 0.5) : 0;
    let at = (full - (wide + gaps * (GAP + gap) + track * (letters - 1))) / 2;
    for (const w of line) {
      for (const it of w.items) {
        if (it.strand >= 0) {
          x[it.strand] = (at + alphabet[it.k]!.l + alphabet[it.k]!.w / 2) * scale;
          row[it.strand] = r;
        }
        at += it.advance + track;
      }
      at += GAP + gap - track;
    }
  });
  return { x, row, rows: rows.length, ticks, scale };
}
