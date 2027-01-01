import { describe, expect, it } from 'vitest';

import outlines from './outlines.json';
import { difference, floorPlan, readable } from './floor.ts';
import { solid, STRIDE } from './solid.ts';

/** Whether a point is in the letter's ink, from the outline itself. */
function ink(c: string, x: number, y: number): boolean {
  const { advance, contours } = (outlines as unknown as Record<string, { advance: number; contours: number[][][] }>)[c]!;
  let turns = 0;
  for (const points of contours)
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length]!;
      if (ay! > y === by! > y) return;
      if (ax! - advance / 2 + ((y - ay!) / (by! - ay!)) * (bx! - ax!) > x) turns += by! > ay! ? 1 : -1;
    });
  return turns !== 0;
}

/** Whether any triangle covers a point, looking from the front (x, y) or from the right (-z, y). */
function covered(mesh: Float32Array, x: number, y: number, right: boolean): boolean {
  for (let i = 0; i < mesh.length; i += STRIDE * 3) {
    const p = [0, 1, 2].map((k) => {
      const o = i + k * STRIDE;
      return [right ? -mesh[o + 2]! : mesh[o]!, mesh[o + 1]!] as const;
    });
    const s = p.map(([ax, ay], k) => {
      const [bx, by] = p[(k + 1) % 3]!;
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    });
    if (s.every((v) => v > 0) || s.every((v) => v < 0)) return true;
  }
  return false;
}

describe('a solid letter', () => {
  it.each([...'AEGMOQRSW28&'])('%s reads as itself from the front and from the right', (c) => {
    const mesh = solid(c);
    let wrong = 0;
    for (let i = 0; i < 400; i++) {
      const [x, y] = [((i * 0.6180339887) % 1) * 1.7 - 0.85, ((i * 0.7548776662) % 1) * 1.4 - 0.3];
      if (covered(mesh, x, y, false) !== ink(c, x, y)) wrong++;
      if (covered(mesh, x, y, true) !== ink(c, x, y)) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it.each([...'EJOU37&'])('%s is closed: its faces together point nowhere', (c) => {
    const mesh = solid(c);
    const sum = [0, 0, 0];
    for (let i = 0; i < mesh.length; i += STRIDE * 3) {
      const [p, q, r] = [0, 1, 2].map((k) => mesh.subarray(i + k * STRIDE, i + k * STRIDE + 3));
      const u = [0, 1, 2].map((k) => q![k]! - p![k]!);
      const v = [0, 1, 2].map((k) => r![k]! - p![k]!);
      sum[0]! += u[1]! * v[2]! - u[2]! * v[1]!;
      sum[1]! += u[2]! * v[0]! - u[0]! * v[2]!;
      sum[2]! += u[0]! * v[1]! - u[1]! * v[0]!;
    }
    for (const s of sum) expect(Math.abs(s)).toBeLessThan(1e-3);
  });
});

describe('the floor plan', () => {
  it('stands each letter once, in the first order from the front and the second from the right', () => {
    const blocks = floorPlan(readable('Eleven plus two'), readable('twelve plus one'));
    expect(blocks).toHaveLength(13);
    expect([...blocks].sort((a, b) => a.x - b.x).map((b) => b.letter).join('')).toBe('ELEVENPLUSTWO');
    expect([...blocks].sort((a, b) => a.back - b.back).map((b) => b.letter).join('')).toBe('TWELVEPLUSONE');
  });

  it('says which letters keep two texts from being anagrams', () => {
    expect(difference(readable('listen'), readable('silence'))).toEqual({ over: 'T', short: 'CE' });
    expect(floorPlan(readable('listen'), readable('silence'))).toEqual([]);
  });
});
