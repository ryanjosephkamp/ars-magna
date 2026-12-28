import { expect, it } from 'vitest';

import { Lister, orders, Orders } from './race.ts';
import { Table } from './table.ts';

const WORDS = ['dirty', 'room', 'dorm', 'it', 'or', 'my', 'dim', 'dory', 'riot', 'try', 'moo', 'rid', 'to', 'rot', 'do', 'mir', 'yo'];

it('goes through every order of the letters once', () => {
  const run = new Orders('dormitory', WORDS);
  while (!run.run(5000));
  expect(orders('dormitory')).toBe(90720n);
  expect(run.done).toBe(90720);
});

it.each(['dormitory', 'dormitorymoodyroom', 'tototo', 'it'])('lists as many anagrams of %s as the table counts', (letters) => {
  const fit = WORDS.filter((w) => [...new Set(w)].every((c) => w.split(c).length <= letters.split(c).length));
  const run = new Lister(letters, fit);
  while (!run.run(700));
  const table = new Table(letters, fit);
  while (table.done < table.words.length) table.next();
  expect(run.done).toBe(table.ways.at(-1));
});
