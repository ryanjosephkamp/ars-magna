import { expect, it } from 'vitest';

import { freed, mends, put } from './swap.ts';

const sorted = (s: string) => [...s].sort().join('');

it('frees the letters of the words taken back, and those not used yet', () => {
  expect(sorted(freed('dormitory', ['dirty', 'room'], new Set([1])).left)).toBe('moor');
  expect(sorted(freed('dormitory', ['dirty'], new Set()).left)).toBe('moor');
  expect(freed('dormitory', ['dirty', 'rooms'], new Set())).toEqual({ left: '', over: 's' });
});
it('says which one word to change when the letters do not match', () => {
  // "rooms" has an s too many, so it goes; "dirty" cannot, since "rooms" would still not fit.
  expect(mends('dormitory', ['dirty', 'rooms'])).toEqual([1]);
  expect(mends('dormitory', ['dirt', 'rooms', 'x'])).toEqual([]);
  expect(mends('dormitory', ['dirty', 'room'])).toEqual([1, 0]);
});
it('puts the new words where the first old one stood', () => {
  expect(put(['my', 'dirt', 'or', 'o'], new Set([1, 3]), ['rid', 'to'])).toEqual(['my', 'rid', 'to', 'or']);
  expect(put(['a', 'b'], new Set([0]), ['c'])).toEqual(['c', 'b']);
});
