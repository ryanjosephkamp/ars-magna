/** Puts lines together into a poem: which rhymes go together, and which lines say something the others have not. */
import type { Line } from './lines.ts';

/** The rhyme scheme for a number of rhymes: a sonnet has seven. */
export const SCHEMES: Record<number, string> = { 7: 'ABAB CDCD EFEF GG', 5: 'ABAB CDCD EE', 4: 'ABAB CDCD', 3: 'ABAB CC', 2: 'ABAB', 1: 'AA' };

const SMALL = new Set('a an the and or but nor of in on at to for from by with as if than that this these those my your his her its our their i me we us he him she it they them you is am are was were be been has have had do does did can could will would so no not up out off who what'.split(' '));

/** Lines by what they rhyme on and then by their last word. */
export type Found = ReadonlyMap<number, ReadonlyMap<string, readonly Line[]>>;
export type Couple = readonly [Line, Line];

const last = (line: Line) => line.words[line.words.length - 1]!;

/** The best pairs of rhyming lines, no two on one rhyme, choosing each so that it repeats as little as it can. */
export function pairUp(found: Found, most: number, rhymes: (a: string, b: string) => boolean): Couple[] {
  const used = new Map<string, number>();
  const openings = new Map<string, number>();
  const again = (line: Line): number => {
    let cost = 0;
    for (const word of line.words) cost += (used.get(word) ?? 0) * (SMALL.has(word) ? 0.12 : 1.6);
    return cost + (openings.get(line.words[0]!) ?? 0) * 0.5;
  };
  const between = (a: Line, b: Line): number => a.words.filter((w) => b.words.includes(w)).reduce((n, w) => n + (SMALL.has(w) ? 0.15 : 1.8), a.words[0] === b.words[0] ? 0.6 : 0);
  const left = new Map([...found].map(([rhyme, by]) => [rhyme, [...by.values()].flatMap((lines) => lines.slice(0, 5))]));
  const out: Couple[] = [];
  while (out.length < most) {
    let best: { rhyme: number; pair: Couple; cost: number } | null = null;
    for (const [rhyme, lines] of left) {
      const priced = lines.map((line) => ({ line, cost: line.cost + again(line) })).sort((a, b) => a.cost - b.cost).slice(0, 12);
      for (let i = 0; i < priced.length; i++) {
        for (let j = i + 1; j < priced.length; j++) {
          const [a, b] = [priced[i]!, priced[j]!];
          if (best && a.cost + b.cost >= best.cost) break;
          if (last(a.line) === last(b.line) || !rhymes(last(a.line), last(b.line))) continue;
          const cost = a.cost + b.cost + between(a.line, b.line);
          if (!best || cost < best.cost) best = { rhyme, pair: [a.line, b.line], cost };
        }
      }
    }
    if (!best) break;
    out.push(best.pair);
    left.delete(best.rhyme);
    for (const line of best.pair) {
      openings.set(line.words[0]!, (openings.get(line.words[0]!) ?? 0) + 1);
      for (const word of line.words) used.set(word, (used.get(word) ?? 0) + 1);
    }
  }
  return out;
}

/** The lines in their places. The best pair ends the poem and the next best opens it. */
export function stanzas(pairs: readonly Couple[]): Line[][] {
  const many = pairs.length >= 7 ? 7 : pairs.length === 6 ? 5 : pairs.length;
  const scheme = SCHEMES[many];
  if (!scheme) return [];
  const use = pairs.slice(0, many);
  const placed = /(.)\1$/.test(scheme) && many > 1 ? [...use.slice(1), use[0]!] : use;
  const next = new Map<string, number>();
  return scheme.split(' ').map((stanza) =>
    [...stanza].map((letter) => {
      const turn = next.get(letter) ?? 0;
      next.set(letter, turn + 1);
      return placed[letter.charCodeAt(0) - 65]![turn]!;
    }),
  );
}
