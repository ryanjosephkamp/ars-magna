/**
 * The floor plan of an anagram. Every letter is one block. How far it stands to the right is its place in the first
 * text, and how far back is its place in the second. So from the front the blocks line up in one order, and from the
 * right in the other, and no block has to change.
 */
import { advance, has } from './solid.ts';

export type Block = {
  readonly letter: string;
  /** Its middle, right along the first text and back along the second. */
  readonly x: number;
  readonly back: number;
  readonly half: number;
  /** Its place in the first text, from 0 to 1. */
  readonly t: number;
};

const SPACE = 0.42;

/** The characters a text puts on the floor, and where each word ends. */
export function readable(text: string): string[] {
  return text
    .normalize('NFD')
    .toUpperCase()
    .split(/[\s/–—-]+/)
    .map((word) => [...word].filter(has).join(''))
    .filter((word) => word.length > 0);
}

/** Every character's middle along a line, centered on 0. */
function along(words: readonly string[]): { letter: string; at: number }[] {
  const out: { letter: string; at: number }[] = [];
  let at = 0;
  words.forEach((word, i) => {
    if (i) at += SPACE;
    for (const letter of word) {
      out.push({ letter, at: at + advance(letter) / 2 });
      at += advance(letter);
    }
  });
  return out.map((p) => ({ letter: p.letter, at: p.at - at / 2 }));
}

/** What stops two texts from being anagrams: the letters only the first has, and those only the second has. */
export function difference(first: readonly string[], second: readonly string[]): { over: string; short: string } {
  const left = [...second.join('')];
  const over: string[] = [];
  for (const c of first.join('')) {
    const i = left.indexOf(c);
    if (i < 0) over.push(c);
    else left.splice(i, 1);
  }
  return { over: over.join(''), short: left.join('') };
}

/** The blocks for a text and an anagram of it, or none when they are not anagrams. */
export function floorPlan(first: readonly string[], second: readonly string[]): Block[] {
  const { over, short } = difference(first, second);
  if (over || short) return [];
  const places = new Map<string, number[]>();
  for (const { letter, at } of along(second)) places.set(letter, [...(places.get(letter) ?? []), at]);
  const line = along(first);
  return line.map(({ letter, at }, i) => ({
    letter,
    x: at,
    back: places.get(letter)!.shift()!,
    half: advance(letter) / 2,
    t: line.length > 1 ? i / (line.length - 1) : 0.5,
  }));
}
