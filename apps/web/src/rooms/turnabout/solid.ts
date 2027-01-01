/**
 * A letter as a solid that reads the same from the front and from the right: what is left when the letter is cut
 * through a block one way, and then through the same block the other way.
 *
 * At any one height the letter's ink is a few spans across. The solid at that height is every span one way crossed with
 * every span the other way, so it is exact: from either side its outline is the letter itself, curves and all. Between
 * two heights where nothing in the outline turns, each span's two ends are straight, and the solid is a few boxes with
 * sloping sides. Those boxes are the mesh.
 *
 * x runs right and y up, with the capitals one unit tall and the letter's middle at x = 0. Seen from the right, the
 * letter runs away from the viewer's left along -z.
 */
import outlines from './outlines.json';

type Outline = { advance: number; contours: number[][][] };
const OUTLINES = outlines as Record<string, Outline>;

export const has = (c: string): boolean => c in OUTLINES;
export const advance = (c: string): number => OUTLINES[c]?.advance ?? 0;

/** One side of the outline between two of its points, the lower first, with the way it faces at each. */
type Edge = { x0: number; y0: number; x1: number; y1: number; n0: [number, number]; n1: [number, number]; up: boolean };

function edgesOf({ advance, contours }: Outline): { edges: Edge[]; levels: number[] } {
  const edges: Edge[] = [];
  const levels = new Set<number>();
  // Ink lies on one side of every contour, the same side all through: which one, the whole area's sign says.
  const area = contours.reduce((sum, points) => sum + points.reduce((s, [x, y], i) => s + x! * points[(i + 1) % points.length]![1]! - points[(i + 1) % points.length]![0]! * y!, 0), 0);
  const out = Math.sign(area);
  for (const raw of contours) {
    const points = raw.filter(([x, y], i) => {
      const [px, py] = raw[(i + raw.length - 1) % raw.length]!;
      return Math.hypot(x! - px!, y! - py!) > 1e-4;
    });
    const n = points.length;
    const at = (i: number): [number, number] => {
      const [x, y] = points[(i + n) % n]!;
      return [x! - advance / 2, y!];
    };
    /** The way the piece from point i to the next faces, out of the ink. */
    const facing = (i: number): [number, number] => {
      const [[ax, ay], [bx, by]] = [at(i), at(i + 1)];
      const l = Math.hypot(bx - ax, by - ay) || 1;
      return [(out * (by - ay)) / l, (out * (ax - bx)) / l];
    };
    /** Two pieces that meet at a shallow angle are one curve, and share the way they face. */
    const blend = (a: [number, number], b: [number, number]): [number, number] => {
      if (a[0] * b[0] + a[1] * b[1] < 0.86) return a;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    for (let i = 0; i < n; i++) {
      const [[ax, ay], [bx, by]] = [at(i), at(i + 1)];
      levels.add(ay);
      if (ay === by) continue;
      const own = facing(i);
      const start = blend(own, facing(i - 1));
      const end = blend(own, facing(i + 1));
      const up = by > ay;
      edges.push(up ? { x0: ax, y0: ay, x1: bx, y1: by, n0: start, n1: end, up } : { x0: bx, y0: by, x1: ax, y1: ay, n0: end, n1: start, up });
    }
  }
  return { edges, levels: [...levels].sort((a, b) => a - b) };
}

type End = { x0: number; x1: number; n0: [number, number]; n1: [number, number] };
type Span = { left: End; right: End };

/** Floats in a corner of the mesh: where it is, and the way it faces. */
export const STRIDE = 6;
const cache = new Map<string, Float32Array>();

/** The letter's triangles, three corners each. */
export function solid(c: string): Float32Array {
  const kept = cache.get(c);
  if (kept) return kept;
  const outline = OUTLINES[c];
  if (!outline) return new Float32Array(0);
  const { edges, levels } = edgesOf(outline);
  const out: number[] = [];
  const quad = (p: readonly number[][], n: readonly number[][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(...p[i]!, ...n[i]!);
  };
  /** Turns a triangle pair around when its corners run the wrong way for the side it faces. Its diagonals say, since a side may have no length. */
  const face = (p: number[][], n: number[][]) => {
    const [a, b, c, d] = [p[0]!, p[1]!, p[2]!, p[3]!];
    const u = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const v = [d[0]! - b[0]!, d[1]! - b[1]!, d[2]! - b[2]!];
    const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const m = n[0]!.map((x, i) => x + n[2]![i]!);
    if (cross[0]! * m[0]! + cross[1]! * m[1]! + cross[2]! * m[2]! < 0) quad([...p].reverse(), [...n].reverse());
    else quad(p, n);
  };

  const spans = (lo: number, hi: number): Span[] => {
    const mid = (lo + hi) / 2;
    const cut = edges
      .filter((e) => e.y0 < mid && e.y1 > mid)
      .map((e) => {
        const [t0, t1] = [(lo - e.y0) / (e.y1 - e.y0), (hi - e.y0) / (e.y1 - e.y0)];
        const lerp = (t: number): [number, number] => [e.n0[0] + (e.n1[0] - e.n0[0]) * t, e.n0[1] + (e.n1[1] - e.n0[1]) * t];
        return { end: { x0: e.x0 + (e.x1 - e.x0) * t0, x1: e.x0 + (e.x1 - e.x0) * t1, n0: lerp(t0), n1: lerp(t1) }, up: e.up };
      })
      .sort((a, b) => a.end.x0 + a.end.x1 - b.end.x0 - b.end.x1);
    const list: Span[] = [];
    let depth = 0;
    let left: End | null = null;
    for (const { end, up } of cut) {
      const was = depth;
      depth += up ? 1 : -1;
      if (was === 0) left = end;
      else if (depth === 0 && left) list.push({ left, right: end });
    }
    return list;
  };

  /** A flat piece at one height: where ink in `here` has none in `there`. */
  const cap = (y: number, here: [number, number][], there: [number, number][], up: 1 | -1) => {
    const cuts = [...new Set([...here, ...there].flat())].sort((a, b) => a - b);
    const inside = (list: [number, number][], x: number) => list.some(([a, b]) => x > a && x < b);
    for (let i = 1; i < cuts.length; i++) {
      const [a, b] = [cuts[i - 1]!, cuts[i]!];
      if (b - a < 1e-5) continue;
      for (let j = 1; j < cuts.length; j++) {
        const [p, q] = [cuts[j - 1]!, cuts[j]!];
        if (q - p < 1e-5) continue;
        const [x, z] = [(a + b) / 2, (p + q) / 2];
        if (!(inside(here, x) && inside(here, z)) || (inside(there, x) && inside(there, z))) continue;
        const n = [0, up, 0];
        face([[a, y, -p], [b, y, -p], [b, y, -q], [a, y, -q]], [n, n, n, n]); // prettier-ignore
      }
    }
  };

  let below: [number, number][] = [];
  for (let i = 1; i < levels.length; i++) {
    const [y0, y1] = [levels[i - 1]!, levels[i]!];
    if (y1 - y0 < 1e-6) continue;
    const list = spans(y0, y1);
    const foot = list.map((s): [number, number] => [s.left.x0, s.right.x0]);
    cap(y0, below, foot, 1);
    cap(y0, foot, below, -1);
    for (const a of list)
      for (const b of list)
        for (const side of [-1, 1] as const) {
          const [ea, eb] = side < 0 ? [a.left, b.left] : [a.right, b.right];
          const [a0, a1, b0, b1] = [ea.n0, ea.n1, eb.n0, eb.n1];
          face(
            [[ea.x0, y0, -b.left.x0], [ea.x0, y0, -b.right.x0], [ea.x1, y1, -b.right.x1], [ea.x1, y1, -b.left.x1]],
            [[a0[0], a0[1], 0], [a0[0], a0[1], 0], [a1[0], a1[1], 0], [a1[0], a1[1], 0]],
          ); // prettier-ignore
          face(
            [[a.left.x0, y0, -eb.x0], [a.right.x0, y0, -eb.x0], [a.right.x1, y1, -eb.x1], [a.left.x1, y1, -eb.x1]],
            [[0, b0[1], -b0[0]], [0, b0[1], -b0[0]], [0, b1[1], -b1[0]], [0, b1[1], -b1[0]]],
          ); // prettier-ignore
        }
    below = list.map((s) => [s.left.x1, s.right.x1]);
  }
  cap(levels.at(-1) ?? 0, below, [], 1);
  const mesh = new Float32Array(out);
  cache.set(c, mesh);
  return mesh;
}
