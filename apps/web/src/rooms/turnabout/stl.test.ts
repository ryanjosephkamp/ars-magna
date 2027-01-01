import { expect, it } from 'vitest';

import { floorPlan, readable } from './floor.ts';
import { piece, sew } from './stl.ts';
import { has, solid, STRIDE } from './solid.ts';

/** The edges that don't have a matching edge the other way. */
function open(corners: readonly number[]): number {
  const edges = new Map<string, number>();
  const name = (i: number) => corners.slice(i, i + 3).map((x) => Math.round(x * 1e4)).join();
  for (let i = 0; i < corners.length; i += 9) {
    const p = [name(i), name(i + 3), name(i + 6)];
    p.forEach((a, k) => {
      const b = p[(k + 1) % 3]!;
      edges.set(`${a} ${b}`, (edges.get(`${a} ${b}`) ?? 0) + 1);
      edges.set(`${b} ${a}`, (edges.get(`${b} ${a}`) ?? 0) - 1);
    });
  }
  return [...edges.values()].filter((n) => n > 0).length;
}

it('closes every letter, digit, and sign for a printer', () => {
  const left = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&'].filter(has).filter((c) => {
    const mesh = solid(c);
    const corners: number[] = [];
    for (let i = 0; i < mesh.length; i += STRIDE) corners.push(mesh[i]! * 12, mesh[i + 1]! * 12, mesh[i + 2]! * 12);
    return open(sew(corners)) > 0;
  });
  expect(left).toEqual([]);
});

it('closes a whole piece', () => {
  const plan = floorPlan(readable('Eleven plus two'), readable('twelve plus one'));
  const corners = piece(plan);
  expect(corners.length).toBeGreaterThan(9000);
  expect(corners.every(Number.isFinite)).toBe(true);
  expect(open(corners)).toBe(0);
});
