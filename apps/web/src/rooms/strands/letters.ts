// The alphabet. Each letter is one unbroken path that comes in at the top and goes out at the bottom, so a strand can
// write it on its way down the page. Where a pen would lift, the strand doubles back over itself instead.
//
// A path is a list of nodes  [x, y, direction, weight]:  x to the right and y down, with the baseline at 0 and the tops
// of the small letters at -1; direction in degrees, 0 right, 90 down, 180 left, 270 up; weight 1 where the strand
// writes and H where it only passes. Two nodes at one place turn it on the spot.

type Node = [x: number, y: number, direction: number, weight: number];
/** x, y, the normal's x and y, weight, length so far. */
export type Sample = [number, number, number, number, number, number];
type Curve = { p: number[]; turn?: undefined; aw: number; bw: number; n: number; need: number };
type Turn = { turn: number; x: number; y: number; d: number; aw: number; bw: number; n: number };
type Piece = Curve | Turn;

export const H = 0.24;
const M = 0.62; // half way from passing to writing
export const ASC = -1.62,
  DESC = 0.56;

/* the ways in and out that most letters share */
const inLeft = (x: number, y = -1, d = 0.33): Node[] => [
  [x + d, y - 0.44, 90, H],
  [x, y, 180, 1],
]; // from above, turning left over a bowl
const inRight = (x: number, y = -1, d = 0.33): Node[] => [
  [x - d, y - 0.44, 90, H],
  [x, y, 0, 1],
]; // from above, turning right
const inDown = (x: number, y: number): Node[] => [
  [x, y - 0.26, 90, H],
  [x, y - 0.02, 90, 0.9],
  [x, y + 0.08, 90, 1],
]; // straight onto a stem
const outDown = (x: number, y = 0): Node[] => [
  [x, y - 0.08, 90, 1],
  [x, y + 0.02, 90, 0.9],
  [x, y + 0.26, 90, H],
]; // off the foot of a stem
const outRight = (x: number, y = 0, d = 0.33): Node[] => [
  [x, y, 0, 1],
  [x + d, y + 0.44, 90, H],
]; // off the bottom of a bowl
const outEnd = (x: number, y: number, dir: number): Node[] => [
  [x, y, dir, 1],
  [x, y, 90, 1],
  [x, y + 0.13, 90, M],
  [x, y + 0.34, 90, H],
]; // off a free end

const R = 0.47; // half the width of a bowl
const bowl: Node[] = [
  [0, -0.5, 90, 1],
  [R, 0, 0, 1],
  [2 * R, -0.5, 270, 1],
];

/* name: [width, room at the left, room at the right, path] */
const LETTERS: Record<string, [number, number, number, Node[]]> = {
  a: [2 * R, 0.13, 0.22, [...inLeft(R), ...bowl, [2 * R, -1, 270, 1], [2 * R, -1, 90, 1], ...outDown(2 * R)]],
  b: [
    2 * R,
    0.22,
    0.13,
    [
      ...inDown(0, ASC),
      [0, -0.5, 90, 1],
      [R, 0, 0, 1],
      [2 * R, -0.5, 270, 1],
      [R, -1, 180, 1],
      [0, -0.5, 90, 1],
      ...outDown(0),
    ],
  ],
  c: [
    0.84,
    0.13,
    0.08,
    [
      ...inRight(R),
      [0.83, -0.81, 48, 1],
      [0.83, -0.81, 228, 1],
      [R, -1, 180, 1],
      [0, -0.5, 90, 1],
      [R, 0, 0, 1],
      ...outEnd(0.83, -0.19, 312),
    ],
  ],
  d: [2 * R, 0.13, 0.22, [...inLeft(R), ...bowl, [2 * R, ASC, 270, 1], [2 * R, ASC, 90, 1], ...outDown(2 * R)]],
  e: [
    2 * R,
    0.13,
    0.1,
    [
      ...inLeft(R),
      [0, -0.5, 90, 1],
      [0, -0.5, 0, 1],
      [2 * R, -0.5, 0, 1],
      [2 * R, -0.5, 270, 1],
      [R, -1, 180, 1],
      [0, -0.5, 90, 1],
      [R, 0, 0, 1],
      ...outEnd(0.84, -0.2, 312),
    ],
  ],
  f: [
    0.56,
    0.1,
    0.04,
    [
      [0.78, ASC - 0.4, 90, H],
      [0.5, ASC, 180, 1],
      [0.2, ASC + 0.32, 90, 1],
      [0.2, -1, 90, 1],
      [0.2, -1, 180, 1],
      [-0.02, -1, 180, 1],
      [-0.02, -1, 0, 1],
      [0.5, -1, 0, 1],
      [0.5, -1, 180, 1],
      [0.2, -1, 180, 1],
      [0.2, -1, 90, 1],
      ...outDown(0.2),
    ],
  ],
  g: [
    2 * R,
    0.13,
    0.22,
    [
      ...inLeft(R),
      ...bowl,
      [2 * R, -1, 270, 1],
      [2 * R, -1, 90, 1],
      [2 * R, 0.14, 90, 1],
      [R, DESC, 180, 1],
      ...outEnd(0.1, 0.42, 215),
    ],
  ],
  h: [
    0.88,
    0.22,
    0.22,
    [
      ...inDown(0, ASC),
      [0, 0, 90, 1],
      [0, 0, 270, 1],
      [0, -0.54, 270, 1],
      [0.46, -1, 0, 1],
      [0.88, -0.56, 90, 1],
      ...outDown(0.88),
    ],
  ],
  i: [
    0,
    0.24,
    0.24,
    [
      [0, ASC - 0.06, 90, H],
      [0, ASC + 0.2, 90, 1.34],
      [0, -1.24, 90, H],
      [0, -1.02, 90, 0.9],
      [0, -0.92, 90, 1],
      ...outDown(0),
    ],
  ],
  j: [
    0.1,
    0.12,
    0.24,
    [
      [0.1, ASC - 0.06, 90, H],
      [0.1, ASC + 0.2, 90, 1.34],
      [0.1, -1.24, 90, H],
      [0.1, -1.02, 90, 0.9],
      [0.1, -0.92, 90, 1],
      [0.1, 0.2, 90, 1],
      [-0.2, DESC, 180, 1],
      ...outEnd(-0.3, DESC - 0.02, 190),
    ],
  ],
  k: [
    0.78,
    0.22,
    0.05,
    [
      ...inDown(0, ASC),
      [0, 0, 90, 1],
      [0, 0, 270, 1],
      [0, -0.4, 270, 1],
      [0, -0.4, 319, 1],
      [0.69, -1, 319, 1],
      [0.69, -1, 139, 1],
      [0.25, -0.617, 139, 1],
      [0.25, -0.617, 49, 1],
      [0.78, 0, 49, 1],
      ...outEnd(0.78, 0, 49).slice(1),
    ],
  ],
  l: [0, 0.24, 0.24, [...inDown(0, ASC), ...outDown(0)]],
  m: [
    1.42,
    0.22,
    0.22,
    [
      ...inDown(0, -1),
      [0, 0, 90, 1],
      [0, 0, 270, 1],
      [0, -0.58, 270, 1],
      [0.38, -1, 0, 1],
      [0.71, -0.6, 90, 1],
      [0.71, 0, 90, 1],
      [0.71, 0, 270, 1],
      [0.71, -0.58, 270, 1],
      [1.09, -1, 0, 1],
      [1.42, -0.6, 90, 1],
      ...outDown(1.42),
    ],
  ],
  n: [
    0.88,
    0.22,
    0.22,
    [
      ...inDown(0, -1),
      [0, 0, 90, 1],
      [0, 0, 270, 1],
      [0, -0.54, 270, 1],
      [0.46, -1, 0, 1],
      [0.88, -0.56, 90, 1],
      ...outDown(0.88),
    ],
  ],
  o: [2 * R, 0.13, 0.13, [...inLeft(R), ...bowl, [R, -1, 180, 1], [0, -0.5, 90, 1], ...outRight(R)]],
  p: [
    2 * R,
    0.22,
    0.13,
    [
      ...inDown(0, -1),
      [0, DESC, 90, 1],
      [0, DESC, 270, 1],
      [0, -0.5, 270, 1],
      [R, -1, 0, 1],
      [2 * R, -0.5, 90, 1],
      [R, 0, 180, 1],
      [0, -0.5, 270, 1],
      [0, -0.5, 90, 1],
      ...outDown(0, DESC),
    ],
  ],
  q: [2 * R, 0.13, 0.22, [...inLeft(R), ...bowl, [2 * R, -1, 270, 1], [2 * R, -1, 90, 1], ...outDown(2 * R, DESC)]],
  r: [
    0.52,
    0.22,
    0.02,
    [
      ...inDown(0, -1),
      [0, 0, 90, 1],
      [0, 0, 270, 1],
      [0, -0.54, 270, 1],
      [0.38, -1, 0, 1],
      [0.55, -0.95, 24, 1],
      [0.55, -0.95, 204, 1],
      [0.38, -1, 180, 1],
      [0, -0.54, 90, 1],
      ...outDown(0),
    ],
  ],
  s: [
    0.72,
    0.12,
    0.1,
    [
      ...inRight(0.37, -1, 0.3),
      [0.69, -0.84, 45, 1],
      [0.69, -0.84, 225, 1],
      [0.37, -1, 180, 1],
      [0.04, -0.755, 90, 1],
      [0.37, -0.5, 16, 1],
      [0.73, -0.245, 90, 1],
      [0.37, 0, 180, 1],
      ...outEnd(0.02, -0.18, 226),
    ],
  ],
  t: [
    0.6,
    0.06,
    0.06,
    [
      ...inDown(0.2, -1.42),
      [0.2, -1, 90, 1],
      [0.2, -1, 180, 1],
      [-0.03, -1, 180, 1],
      [-0.03, -1, 0, 1],
      [0.53, -1, 0, 1],
      [0.53, -1, 180, 1],
      [0.2, -1, 180, 1],
      [0.2, -1, 90, 1],
      [0.2, -0.32, 90, 1],
      ...outRight(0.52, 0, 0.26),
    ],
  ],
  u: [
    0.88,
    0.22,
    0.22,
    [
      ...inDown(0, -1),
      [0, -0.44, 90, 1],
      [0.42, 0, 0, 1],
      [0.88, -0.46, 270, 1],
      [0.88, -1, 270, 1],
      [0.88, -1, 90, 1],
      ...outDown(0.88),
    ],
  ],
  v: [
    0.88,
    0.05,
    0.05,
    [
      [0, -1.3, 90, H],
      [0, -1, 90, 0.9],
      [0, -1, 66, 1],
      [0.44, 0, 66, 1],
      [0.44, 0, 294, 1],
      [0.88, -1, 294, 1],
      [0.88, -1, 114, 1],
      [0.44, 0, 114, 1],
      ...outEnd(0.44, 0, 114).slice(1),
    ],
  ],
  w: [
    1.32,
    0.05,
    0.05,
    [
      [0, -1.3, 90, H],
      [0, -1, 90, 0.9],
      [0, -1, 71, 1],
      [0.34, 0, 71, 1],
      [0.34, 0, 288, 1],
      [0.66, -0.98, 288, 1],
      [0.66, -0.98, 72, 1],
      [0.98, 0, 72, 1],
      [0.98, 0, 289, 1],
      [1.32, -1, 289, 1],
      [1.32, -1, 109, 1],
      [0.98, 0, 109, 1],
      ...outEnd(0.98, 0, 109).slice(1),
    ],
  ],
  x: [
    0.8,
    0.06,
    0.06,
    [
      [0, -1.3, 90, H],
      [0, -1, 90, 0.9],
      [0, -1, 51, 1],
      [0.4, -0.5, 51, 1],
      [0.4, -0.5, 309, 1],
      [0.8, -1, 309, 1],
      [0.8, -1, 129, 1],
      [0, 0, 129, 1],
      [0, 0, 309, 1],
      [0.4, -0.5, 309, 1],
      [0.4, -0.5, 51, 1],
      [0.8, 0, 51, 1],
      ...outEnd(0.8, 0, 51).slice(1),
    ],
  ],
  y: [
    0.88,
    0.05,
    0.05,
    [
      [0, -1.3, 90, H],
      [0, -1, 90, 0.9],
      [0, -1, 66, 1],
      [0.44, 0, 66, 1],
      [0.44, 0, 294, 1],
      [0.88, -1, 294, 1],
      [0.88, -1, 114, 1],
      [0.19, DESC, 114, 1],
      ...outEnd(0.19, DESC, 114).slice(1),
    ],
  ],
  z: [
    0.76,
    0.1,
    0.1,
    [
      [0, -1.34, 90, H],
      [0, -1, 90, 0.9],
      [0, -1, 0, 1],
      [0.74, -1, 0, 1],
      [0.74, -1, 126.5, 1],
      [0, 0, 126.5, 1],
      [0, 0, 0, 1],
      [0.6, 0, 0, 1],
      ...outRight(0.76, 0, 0.24),
    ],
  ],
  /* the apostrophe, which no string passes through */
  "'": [
    0,
    0.1,
    0.1,
    [
      [0.07, ASC - 0.1, 90, H],
      [0.08, ASC + 0.12, 92, 1.4],
      [0.05, -1.32, 112, 0.95],
      [-0.08, -1.1, 128, H],
    ],
  ],
};

const rad = Math.PI / 180;
/** The path as cubic pieces: [x0,y0, x1,y1, x2,y2, x3,y3, weight at the start, weight at the end], or a turn on the spot. */
function pieces(nodes: Node[]): Piece[] {
  const out: Piece[] = [];
  for (let i = 1; i < nodes.length; i++) {
    const [ax, ay, ad, aw] = nodes[i - 1]!,
      [bx, by, bd, bw] = nodes[i]!,
      dx = bx - ax,
      dy = by - ay;
    if (Math.abs(dx) + Math.abs(dy) < 1e-4) {
      let t = ((bd - ad + 540) % 360) - 180;
      if (t === -180) t = 180;
      if (t) out.push({ turn: t, x: ax, y: ay, d: ad, aw, bw, n: 0 });
      continue;
    }
    const ux = Math.cos(ad * rad),
      uy = Math.sin(ad * rad),
      vx = Math.cos(bd * rad),
      vy = Math.sin(bd * rad),
      K = 0.5523;
    const ha = K * Math.max(Math.abs(dx * ux + dy * uy), 0.02),
      hb = K * Math.max(Math.abs(dx * vx + dy * vy), 0.02);
    out.push({ p: [ax, ay, ax + ux * ha, ay + uy * ha, bx - vx * hb, by - vy * hb, bx, by], aw, bw, n: 0, need: 0 });
  }
  return out;
}
const at = (p: number[], t: number): [number, number] => {
  const s = 1 - t;
  const [a, b, c, d] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
  return [a * p[0]! + b * p[2]! + c * p[4]! + d * p[6]!, a * p[1]! + b * p[3]! + c * p[5]! + d * p[7]!];
};
const along = (p: number[], t: number): [number, number] => {
  const s = 1 - t;
  const [a, b, c] = [s * s, 2 * s * t, t * t];
  const x = a * (p[2]! - p[0]!) + b * (p[4]! - p[2]!) + c * (p[6]! - p[4]!);
  const y = a * (p[3]! - p[1]!) + b * (p[5]! - p[3]!) + c * (p[7]! - p[5]!);
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};
const ease = (t: number) => t * t * (3 - 2 * t);

/** A letter as `count` samples along its path, turns on the spot included. */
function sample(nodes: Node[], count: number, turnSamples = 7): Sample[] {
  const list = pieces(nodes);
  const curves: Curve[] = [];
  let total = 0;
  let turns = 0;
  for (const c of list) {
    if (c.turn !== undefined) {
      c.n = Math.max(3, Math.round((turnSamples * Math.abs(c.turn)) / 180));
      turns += c.n;
      continue;
    }
    let [x, y] = at(c.p, 0);
    let [ox, oy] = along(c.p, 0);
    let long = 0;
    let bend = 0;
    for (let i = 1; i <= 24; i++) {
      const [u, v] = at(c.p, i / 24);
      const [qx, qy] = along(c.p, i / 24);
      long += Math.hypot(u - x, v - y);
      bend += Math.abs(Math.atan2(ox * qy - oy * qx, ox * qx + oy * qy));
      [x, y, ox, oy] = [u, v, qx, qy];
    }
    c.need = long * 0.8 + bend * 1.15 + Math.abs(c.aw - c.bw) * 1.2 + 0.12;
    total += c.need;
    curves.push(c);
  }
  // Bends and changes of weight get more of the samples than straight runs do.
  const free = count - turns - 1;
  let used = 0;
  for (const c of curves) used += c.n = Math.max(1, Math.floor((free * c.need) / total));
  for (const c of [...curves].sort((a, b) => b.need / b.n - a.need / a.n)) {
    if (used >= free) break;
    c.n++;
    used++;
  }
  const last = curves.at(-1);
  if (last) last.n += free - used;

  const out: Sample[] = [];
  let length = 0;
  for (const c of list) {
    if (c.turn !== undefined) {
      for (let i = 1; i <= c.n; i++) {
        const a = (c.d + (c.turn * i) / (c.n + 1)) * rad;
        out.push([c.x, c.y, -Math.sin(a), Math.cos(a), c.aw + (c.bw - c.aw) * (i / (c.n + 1)), length]);
      }
      continue;
    }
    let [x, y] = at(c.p, 0);
    if (out.length === 0) {
      const [u, v] = along(c.p, 0);
      out.push([x, y, -v, u, c.aw, 0]);
    }
    for (let i = 1; i <= c.n; i++) {
      const t = i / c.n;
      const [px, py] = at(c.p, t);
      const [u, v] = along(c.p, t);
      length += Math.hypot(px - x, py - y);
      [x, y] = [px, py];
      out.push([px, py, -v, u, c.aw + (c.bw - c.aw) * ease(t), length]);
    }
  }
  while (out.length < count) out.push([...out.at(-1)!]);
  out.length = count;
  return out;
}

export type Letter = {
  readonly name: string;
  /** Its width, and the room it keeps at the left and the right. */
  readonly w: number;
  readonly l: number;
  readonly r: number;
  readonly advance: number;
  /** Where the strand comes in and goes out. */
  readonly in: readonly [number, number];
  readonly out: readonly [number, number];
  readonly points: readonly Sample[];
};

export const SAMPLES = 88;

/** a to z, then the apostrophe. */
export const alphabet: readonly Letter[] = Object.entries(LETTERS).map(([name, [w, l, r, path]]) => {
  const [first, last] = [path[0]!, path.at(-1)!];
  return { name, w, l, r, advance: w + l + r, in: [first[0], first[1]], out: [last[0], last[1]], points: sample(path, SAMPLES) };
});
