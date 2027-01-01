/**
 * Every anagram of a text on one flat sheet, each with the same room: the slip of paper in a fortune cookie, 2½ by ½
 * inches. The sheet is cut up the way the engine files the list. Every anagram has a word with the text's rarest letter, so
 * the sheet is divided among those words, each getting a block as large as the anagrams it has; each block is divided
 * among the words that can come next; and so on down to single slips. Lengths are in meters.
 */

export const SLIP = 0.0635 * 0.0127;

/** Something the sheet asks the engine: what is filed under a beginning. */
export type Level = readonly { readonly id: number; readonly word: string; readonly at: string; readonly ways: string }[];

export type Block = {
  readonly word: string;
  readonly path: readonly number[];
  /** The place its anagrams start at in the list, and how many they are. */
  readonly at: bigint;
  readonly ways: bigint;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Which of the flat colors it is painted in, and how far it is lightened (above 0) or darkened. */
  readonly hue: number;
  readonly shade: number;
  readonly up: Block | null;
  /** Undefined until asked for; empty for a single slip. */
  under?: readonly Block[];
  asked?: boolean;
  /** How far it has opened to show what is in it, from 0 to 1, and whether it should be. */
  open?: number;
  wide?: boolean;
  /** A slip's anagram, in the order that reads best. */
  says?: readonly string[];
};

export function root(total: bigint, aspect: number): Block {
  const area = Number(total) * SLIP;
  const w = Math.sqrt(area * aspect);
  return { word: '', path: [], at: 0n, ways: total, x: 0, y: 0, w, h: area / w, hue: -1, shade: 0, up: null };
}

/**
 * Cuts a rectangle into pieces of the given sizes, largest first, each piece as near as it can be to `wide` times as wide as
 * it is high. (Squarified treemap: Bruls, Huizing, and van Wijk, 2000.)
 */
export function cut(sizes: readonly number[], x: number, y: number, w: number, h: number, wide: number): { x: number; y: number; w: number; h: number }[] {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  let left = sizes.reduce((a, b) => a + b, 0);
  // Worked out in a plane where the wanted shape is a square.
  let [px, py, pw, ph] = [x / wide, y, w / wide, h];
  const worst = (sum: number, big: number, small: number, side: number) => Math.max((side * side * big) / (sum * sum), (sum * sum) / (side * side * small));
  for (let i = 0; i < sizes.length; ) {
    const scale = (pw * ph) / left;
    const side = Math.min(pw, ph);
    let sum = sizes[i]! * scale;
    const big = sum;
    let j = i + 1;
    while (j < sizes.length) {
      const next = sizes[j]! * scale;
      if (worst(sum + next, big, next, side) > worst(sum, big, sizes[j - 1]! * scale, side)) break;
      sum += next;
      j++;
    }
    const deep = j === sizes.length ? Math.max(pw, ph) : sum / side;
    let at = 0;
    for (let k = i; k < j; k++) {
      const along = (sizes[k]! * scale * side) / sum;
      out.push(pw >= ph ? { x: px * wide, y: py + at, w: deep * wide, h: along } : { x: (px + at) * wide, y: py, w: along * wide, h: deep });
      at += along;
      left -= sizes[k]!;
    }
    if (pw >= ph) { px += deep; pw -= deep; } else { py += deep; ph -= deep; }
    i = j;
  }
  return out;
}

const HUES = 8;

/** Divides a block among the words that come next in it. */
export function divide(block: Block, level: Level): void {
  const words = [...level].sort((a, b) => (BigInt(b.ways) > BigInt(a.ways) ? 1 : BigInt(b.ways) < BigInt(a.ways) ? -1 : a.id - b.id));
  const wide = block.ways <= 60n ? 4 : 1.9;
  const parts = cut(words.map((w) => Number(w.ways)), block.x, block.y, block.w, block.h, wide);
  block.under = words.map((w, i) => ({
    word: w.word,
    path: [...block.path, w.id],
    at: BigInt(w.at),
    ways: BigInt(w.ways),
    ...parts[i]!,
    hue: block.hue < 0 ? (i * 3 + Math.floor(i / HUES)) % HUES : block.hue,
    shade: block.hue < 0 ? 0 : Math.max(-0.3, Math.min(0.34, block.shade + (((i * 5) % 7) - 3) * 0.045)),
    up: block,
  }));
}

/** What part of the sheet is looked at: its middle, and how many meters the window is wide. */
export type View = { readonly x: number; readonly y: number; readonly w: number };

/** The way from one view to another as a single steady zoom about one point, or a slide when the sizes are the same. */
export function between(a: View, b: View, t: number): View {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const w = a.w * Math.pow(b.w / a.w, t);
  const f = Math.abs(b.w / a.w - 1) < 1e-3 ? 1 - t : (w - b.w) / (a.w - b.w);
  return { x: b.x + (a.x - b.x) * f, y: b.y + (a.y - b.y) * f, w };
}

const MILE = 1609.344;
const FOOT = 0.3048;

/** A length in everyday American units. */
export function length(m: number): string {
  const n = (x: number) => (x >= 100 ? Math.round(x).toLocaleString('en-US') : String(+x.toPrecision(2)));
  if (m < 0.9 * FOOT) return `${n(m / 0.0254)} inches`;
  if (m < 1200 * FOOT) return `${n(m / FOOT)} feet`;
  const miles = m / MILE;
  if (miles >= 1e6) return `${n(miles / 1e6)} million miles`;
  return `${miles >= 1000 ? (+miles.toPrecision(2)).toLocaleString('en-US') : n(miles)} miles`;
}

export function area(m2: number): string {
  const n = (x: number) => (x >= 100 ? (+x.toPrecision(3)).toLocaleString('en-US') : String(+x.toPrecision(2)));
  const feet = m2 / (FOOT * FOOT);
  if (feet < 1) return `${n(feet * 144)} square inches`;
  if (feet < 43560) return `${n(feet)} square feet`;
  const acres = feet / 43560;
  if (acres < 640) return `${n(acres)} acres`;
  const miles = acres / 640;
  if (miles >= 1e9) return `${n(miles / 1e9)} billion square miles`;
  if (miles >= 1e6) return `${n(miles / 1e6)} million square miles`;
  return `${n(miles)} square miles`;
}

/** The areas a sheet is held up against, smallest first, in square meters. */
const PLACES: readonly (readonly [string, number])[] = [
  ['a sheet of letter paper', 0.0603], ['a door', 1.86], ['a parking space', 15], ['a tennis court', 260.8], ['a football field', 5351], ['the National Mall', 5.9e5],
  ['Central Park', 3.41e6], ['Manhattan', 5.9e7], ['San Francisco', 1.214e8], ['Rhode Island', 4.001e9], ['Texas', 6.956e11], ['the United States', 9.834e12], ['the Moon', 3.793e13], ['the Earth, oceans and all', 5.101e14], ['Jupiter', 6.142e16], ['the Sun', 6.079e18],
]; // prettier-ignore

/** How many times over a sheet covers the largest thing it can cover. */
export function covers(m2: number): string {
  const [name, size] = PLACES.filter(([, a]) => a <= m2 * 1.02).at(-1) ?? PLACES[0]!;
  const n = m2 / size;
  if (n < 0.98) return `about ${Math.max(1, Math.round(n * 100))}% of ${name}`;
  if (n < 1.06) return `all of ${name}`;
  if (n < 1.9) return `all of ${name}, and ${Math.round((n - 1) * 100)}% more`;
  return `${name} ${n < 10 ? String(+n.toPrecision(2)) : Math.round(n).toLocaleString('en-US')} times over`;
}

/** How long it takes to read them all, one a second, day and night. */
export function reading(total: bigint): string {
  const s = Number(total);
  const n = (x: number, one: string) => { const r = x >= 100 ? (+x.toPrecision(3)).toLocaleString('en-US') : String(+x.toPrecision(2)); return `${r} ${one}${r === '1' ? '' : 's'}`; }; // prettier-ignore
  if (s < 60) return n(s, 'second');
  if (s < 3600) return n(s / 60, 'minute');
  if (s < 86400) return n(s / 3600, 'hour');
  if (s < 86400 * 365) return n(s / 86400, 'day');
  const years = s / 31556952;
  const names = ['million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion'];
  if (years >= 1e6) {
    const k = Math.min(names.length, Math.floor(Math.log10(years * 1.0000001) / 3) - 1);
    return `${(+(years / 1000 ** (k + 1)).toPrecision(3)).toLocaleString('en-US')} ${names[k - 1]!} years`;
  }
  return n(years, 'year');
}
