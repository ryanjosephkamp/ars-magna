import { expect, it } from 'vitest';

import { boxes, layout, Table } from './table.ts';

const WORDS = ['dirty', 'room', 'dorm', 'it', 'or', 'my', 'dim', 'dory', 'riot', 'try', 'moo', 'rid', 'to', 'rot'];

/** Every set of words that spells the letters, found by trying. */
function tried(letters: string, words: readonly string[], from = 0): number {
  if (!letters) return 1;
  let n = 0;
  for (let i = from; i < words.length; i++) {
    let left = letters;
    if ([...words[i]!].every((c) => { const at = left.indexOf(c); if (at < 0) return false; left = left.slice(0, at) + left.slice(at + 1); return true; })) n += tried(left, words, i);
  }
  return n;
}

it('has a box for every handful of letters', () => {
  expect(boxes('dormitory')).toBe(2 ** 5 * 3 ** 2);
  const t = new Table('dormitory', WORDS);
  expect(t.size).toBe(288);
  expect(new Set(Array.from({ length: 288 }, (_, i) => t.spell(i))).size).toBe(288);
});

it('counts what trying every set of words finds, in every box', () => {
  const t = new Table('dormitory', WORDS);
  while (t.done < WORDS.length) t.next();
  for (let box = 0; box < t.size; box++) {
    expect(t.ways[box]).toBe(tried(t.spell(box), WORDS));
    if (t.ways[box]! <= 5) expect(t.some(box, 9).length).toBe(t.ways[box]);
  }
});

it('takes words back out the way they came', () => {
  const t = new Table('toottoot', ['to', 'too', 'toot', 'ot']);
  const seen = [t.ways.slice()];
  while (t.done < 4) { t.next(); seen.push(t.ways.slice()); }
  for (let k = 3; k >= 0; k--) { t.back(); expect(t.ways).toEqual(seen[k]); }
});

it('gives every box one place on the page', () => {
  const t = new Table('dormitory', WORDS);
  const { cols, rows, place, at } = layout(t, 1);
  expect(cols * rows).toBe(288);
  expect(new Set(place).size).toBe(288);
  for (let box = 0; box < 288; box++) expect(at[place[box]!]).toBe(box);
  expect(place[287]).toBe(287);
});
