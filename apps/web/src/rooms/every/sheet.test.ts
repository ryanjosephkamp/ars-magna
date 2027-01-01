import { expect, it } from 'vitest';

import { between, covers, cut, divide, length, reading, root, SLIP } from './sheet.ts';

it('cuts a sheet into pieces that cover it once, each as large as its share', () => {
  const sizes = Array.from({ length: 400 }, (_, i) => Math.ceil(9000 / (i + 1) ** 1.2));
  const all = sizes.reduce((a, b) => a + b, 0);
  const [w, h] = [40, 25];
  const parts = cut(sizes, 3, 5, w, h, 2);
  parts.forEach((p, i) => {
    expect((p.w * p.h) / (w * h)).toBeCloseTo(sizes[i]! / all, 9);
    expect(p.x).toBeGreaterThan(3 - 1e-9);
    expect(p.x + p.w).toBeLessThan(43 + 1e-9);
    expect(p.y + p.h).toBeLessThan(30 + 1e-9);
  });
  for (let i = 0; i < 300; i++) {
    const [x, y] = [3 + ((i * 0.618034) % 1) * w, 5 + ((i * 0.754877) % 1) * h];
    expect(parts.filter((p) => x > p.x && x < p.x + p.w && y > p.y && y < p.y + p.h).length).toBeLessThan(2);
  }
  expect(parts.reduce((s, p) => s + p.w * p.h, 0)).toBeCloseTo(w * h, 6);
});

it('gives every anagram the same room, on every level', () => {
  const sheet = root(1000n, 1.4);
  divide(sheet, [{ id: 1, word: 'a', at: '0', ways: '700' }, { id: 2, word: 'b', at: '700', ways: '299' }, { id: 3, word: 'c', at: '999', ways: '1' }]);
  for (const b of sheet.under!) expect(b.w * b.h).toBeCloseTo(Number(b.ways) * SLIP, 9);
  expect(sheet.under!.map((b) => b.word)).toEqual(['a', 'b', 'c']);
});

it('zooms about one point that never moves', () => {
  const [a, b] = [{ x: 4e6, y: 1e6, w: 5e6 }, { x: 12.5, y: 40, w: 0.09 }];
  expect(between(a, b, 0)).toEqual(a);
  expect(between(a, b, 1)).toEqual(b);
  const f = (v: { x: number; w: number }) => v.x - (v.w * (a.x - b.x)) / (a.w - b.w);
  for (const t of [0.2, 0.5, 0.9]) expect(f(between(a, b, t))).toBeCloseTo(f(b), 3);
});

it('says sizes the way people do', () => {
  expect(length(0.0635)).toBe('2.5 inches');
  expect(length(109.7)).toBe('360 feet');
  expect(length(1609.344 * 2300)).toBe('2,300 miles');
  expect(covers(9.834e12 * 1.77)).toBe('all of the United States, and 77% more');
  expect(covers(260.8 * 3)).toBe('a tennis court 3 times over');
  expect(reading(60n * 3n)).toBe('3 minutes');
  expect(reading(31556952n)).toBe('1 year');
  expect(reading(31556952n * 683n * 10n ** 6n)).toBe('683 million years');
  expect(reading(31556952n * 893n * 10n ** 15n)).toBe('893 quadrillion years');
});
