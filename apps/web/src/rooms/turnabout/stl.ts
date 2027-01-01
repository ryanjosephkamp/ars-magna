/** The blocks on one base, as a file for a 3D printer: binary STL, in millimeters, with z up. */
import type { Block } from './floor.ts';
import { solid, STRIDE } from './solid.ts';

/** How long the finished piece is on its longer side, and how thick its base. */
const LONG = 160;
const BASE = 2.4;

type Point = readonly [number, number, number];
const name = (p: Point) => p.map((x) => Math.round(x * 1e4)).join();

/**
 * The same surface with every edge shared by exactly the triangles on its two sides. Where one long edge runs beside
 * several short ones, the triangle that owns it is split at each corner it passes.
 */
export function sew(corners: readonly number[]): number[] {
  const triangles: Point[][] = [];
  for (let i = 0; i < corners.length; i += 9) {
    const t = [0, 3, 6].map((k): Point => [corners[i + k]!, corners[i + k + 1]!, corners[i + k + 2]!]);
    if (new Set(t.map(name)).size === 3) triangles.push(t);
  }
  const edges = new Map<string, number>();
  const count = (a: Point, b: Point, by: number) => edges.set(`${name(a)} ${name(b)}`, (edges.get(`${name(a)} ${name(b)}`) ?? 0) + by);
  for (const t of triangles) t.forEach((a, k) => (count(a, t[(k + 1) % 3]!, 1), count(t[(k + 1) % 3]!, a, -1)));
  const loose = new Map<string, Point>();
  for (const t of triangles)
    t.forEach((a, k) => {
      const b = t[(k + 1) % 3]!;
      if (edges.get(`${name(a)} ${name(b)}`)) loose.set(name(a), a).set(name(b), b);
    });
  const points = [...loose.values()];

  /** The loose corners on the way from one point to another, in order. */
  const passed = (a: Point, b: Point): Point[] => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l] as const;
    const on: [number, Point][] = [];
    for (const p of points) {
      const e = [p[0] - a[0], p[1] - a[1], p[2] - a[2]] as const;
      const along = e[0] * d[0] + e[1] * d[1] + e[2] * d[2];
      if (along < 1e-3 || along > l - 1e-3) continue;
      if (Math.hypot(e[0] - d[0] * along, e[1] - d[1] * along, e[2] - d[2] * along) < 5e-4) on.push([along, p]);
    }
    return on.sort((x, y) => x[0] - y[0]).map(([, p]) => p);
  };
  const out: number[] = [];
  for (const t of triangles) {
    const border = t.flatMap((a, k) => [a, ...passed(a, t[(k + 1) % 3]!)]);
    if (border.length === 3) out.push(...t.flat());
    else {
      const middle = [0, 1, 2].map((i) => (t[0]![i]! + t[1]![i]! + t[2]![i]!) / 3);
      border.forEach((a, k) => out.push(...a, ...border[(k + 1) % border.length]!, ...middle));
    }
  }
  return out;
}

/** The corners of every triangle, in millimeters. */
export function piece(blocks: readonly Block[]): number[] {
  const [xs, zs] = [blocks.map((b) => [b.x - b.half, b.x + b.half]).flat(), blocks.map((b) => [-b.back - b.half, -b.back + b.half]).flat()];
  const [x0, x1, z0, z1] = [Math.min(...xs) - 0.25, Math.max(...xs) + 0.25, Math.min(...zs) - 0.25, Math.max(...zs) + 0.25];
  const scale = LONG / Math.max(x1 - x0, z1 - z0);
  const corners: number[] = [];
  const point = (x: number, y: number, z: number) => corners.push(x * scale, -z * scale, y * scale + BASE);
  const whole: number[] = [];
  for (const b of blocks) {
    const mesh = solid(b.letter);
    // The letters stand a hair into the base, so that the two are one piece.
    for (let i = 0; i < mesh.length; i += STRIDE) point(mesh[i]! + b.x, mesh[i + 1]! <= 0.001 ? mesh[i + 1]! - 0.02 : mesh[i + 1]!, mesh[i + 2]! - b.back);
    whole.push(...sew(corners.splice(0)));
  }
  const low = -BASE / scale;
  const box = [x0, x1].flatMap((x) => [low, 0].flatMap((y) => [z0, z1].map((z) => [x, y, z] as const)));
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]] as const)
    for (const i of [a, b, c, a, c, d]) point(...box[i]!);
  return whole.concat(corners);
}

export function stl(blocks: readonly Block[]): Blob {
  const corners = piece(blocks);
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
