/** The blocks on one base, as a file for a 3D printer: binary STL, in millimeters, with z up. */
import type { Block } from './floor.ts';
import { solid, STRIDE } from './solid.ts';

/** How long the finished piece is on its longer side, and how thick its base. */
const LONG = 160;
const BASE = 2.4;

export function stl(blocks: readonly Block[]): Blob {
  const [xs, zs] = [blocks.map((b) => [b.x - b.half, b.x + b.half]).flat(), blocks.map((b) => [-b.back - b.half, -b.back + b.half]).flat()];
  const [x0, x1, z0, z1] = [Math.min(...xs) - 0.25, Math.max(...xs) + 0.25, Math.min(...zs) - 0.25, Math.max(...zs) + 0.25];
  const scale = LONG / Math.max(x1 - x0, z1 - z0);
  const corners: number[] = [];
  const point = (x: number, y: number, z: number) => corners.push(x * scale, -z * scale, y * scale + BASE);
  for (const b of blocks) {
    const mesh = solid(b.letter);
    // The letters stand a hair into the base, so that the two are one piece.
    for (let i = 0; i < mesh.length; i += STRIDE) point(mesh[i]! + b.x, mesh[i + 1]! <= 0.001 ? mesh[i + 1]! - 0.02 : mesh[i + 1]!, mesh[i + 2]! - b.back);
  }
  const low = -BASE / scale;
  const box = [x0, x1].flatMap((x) => [low, 0].flatMap((y) => [z0, z1].map((z) => [x, y, z] as const)));
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]] as const)
    for (const i of [a, b, c, a, c, d]) point(...box[i]!);

  const count = corners.length / 9;
  const file = new DataView(new ArrayBuffer(84 + count * 50));
  file.setUint32(80, count, true);
  for (let t = 0; t < count; t++) {
    const p = corners.slice(t * 9, t * 9 + 9) as [number, number, number, number, number, number, number, number, number];
    const u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]] as const;
    const v = [p[6] - p[0], p[7] - p[1], p[8] - p[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    [...n.map((x) => x / l), ...p].forEach((x, i) => file.setFloat32(84 + t * 50 + i * 4, x, true));
  }
  return new Blob([file.buffer], { type: 'model/stl' });
}
