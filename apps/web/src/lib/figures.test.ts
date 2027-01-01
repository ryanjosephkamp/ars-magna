import { expect, it } from 'vitest';

import { byWords, share, short, without, wordFilter } from './figures.ts';

it('says a share the way people do', () => {
  expect([share(1n, 8n), share(1n, 3n), share(34n, 1000n), share(5n, 10_000n), share(1n, 10n ** 9n), share(7n, 7n), share(0n, 7n), share(9999n, 10_000n)]).toEqual(['13%', '33%', '3.4%', '0.05%', 'under 0.01%', '100%', '0%', 'over 99.9%']);
});
it('takes how many have at most n words apart into how many have exactly n', () => {
  expect(byWords([0n, 4n, 60n, 115n])).toEqual([{ words: 1, count: 0n }, { words: 2, count: 4n }, { words: 3, count: 56n }, { words: 4, count: 55n }]);
});
it('filters words by letters or by a pattern', () => {
  const some = (typed: string) => ['room', 'moor', 'dirty', 'dormitory', 'or'].filter(wordFilter(typed));
  expect(some('')).toHaveLength(5);
  expect(some('or')).toEqual(['moor', 'dormitory', 'or']);
  expect(some('?oo?')).toEqual(['room', 'moor']);
  expect(some('d*y')).toEqual(['dirty', 'dormitory']);
  expect(some('$.')).toEqual([]);
  expect(some('$?')).toEqual([]);
});
it('writes big counts short', () => {
  expect([0n, 9_999n, 10_000n, 123_456n, 999_600n, 3_400_000n, 21_566_263_775_534_429n].map(short)).toEqual(['0', '9,999', '10K', '123K', '1M', '3.4M', '2.2e16']);
});
it('takes one letter out of a text', () => {
  expect(without('Dirty room', 'o')).toBe('Dirty rom');
  expect(without('to be a', 'a')).toBe('to be');
  expect(without('abc', 'z')).toBe('abc');
});
