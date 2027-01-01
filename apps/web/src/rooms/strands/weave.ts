/**
 * The strands in motion. Every letter of the text is a strand with a place in every line; when the lines change, each
 * strand slides to its new places on springs. A new strand comes down from the top and writes its way; one that is no
 * longer needed is let go and runs off the page.
 */
import { alphabet, SAMPLES } from './letters.ts';
import { measure, place, textOf, type Fit, type Placed, type Text } from './layout.ts';

/** Points on a strand's way down from the line above, and floats in one piece of a strand. */
export const DOWN = 40;
export const FLOATS = 20;
/** The most rows kept, how far apart lines are, and the rows inside a line, in letter sizes. */
export const ROWS = 420;
export const PITCH = 4.1;
export const INNER = 2.95;

const SPLIT = DOWN / (DOWN + SAMPLES);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export type Color = [number, number, number];
let seeds = 1;

class Strand {
  readonly key: number;
  readonly k: number;
  readonly seed: number;
  x = new Float32Array(ROWS);
  v = new Float32Array(ROWS);
  to = new Float32Array(ROWS);
  row = new Float32Array(ROWS);
  rowTo = new Uint8Array(ROWS);
  sway = new Float32Array(ROWS);
  swayV = new Float32Array(ROWS);
  top = 0;
  topTo = 0;
  color: Color = [0, 0, 0];
  colorTo: Color = [0, 0, 0];
  fresh = true;
  /** How far down it has written, and from where: a strand let go runs out from its top. */
  head = 0;
  speed = 2300;
  tail = -1e9;
  fall = 900;
  last = Infinity;
  constructor(key: number, k: number) {
    this.key = key;
    this.k = k;
    seeds = (seeds * 16807) % 2147483647;
    this.seed = seeds / 2147483647;
  }
}

export type Space = { left: number; width: number; most: number; least: number; first: number };

export class Weave {
  strands: Strand[] = [];
  lines: readonly (readonly string[])[] = [];
  placed: Placed[] = [];
  text: Text = textOf([]);
  size = 20;
  fit: Fit = { size: 20, units: 1, rows: 1 };
  data = new Float32Array(FLOATS * 4096);
  first = 100;
  /** The line lit, or -1, and how far the light has come. Line 0 is the text as typed. */
  lit = -1;
  #litLast = -1;
  #litNow = 0;
  #gone: Strand[] = [];
  #window: [number, number] = [0, -1];
  #awake = 0;
  #space: Space | null = null;
  readonly #inks: (t: number) => Color;

  constructor(inks: (t: number) => Color) {
    this.#inks = inks;
  }

  stir(ms = 1200): void {
    this.#awake = Math.max(this.#awake, performance.now() + ms);
  }

  room(space: Space): void {
    this.#space = space;
    this.#arrange();
    this.size = this.fit.size;
    this.stir();
  }

  /** The text, and the lines under it. Strands whose letters stay keep going; the rest are let go. */
  show(words: readonly string[], lines: readonly (readonly string[])[]): void {
    const text = textOf(words);
    const old = new Map(this.strands.map((s) => [s.key, s]));
    const seen = new Array<number>(26).fill(0);
    let fresh = 0;
    this.strands = text.letters.map((k) => {
      const key = k * 100 + seen[k]!++;
      const kept = old.get(key);
      if (kept) {
        old.delete(key);
        return kept;
      }
      const s = new Strand(key, k);
      s.head = -fresh++ * 34;
      return s;
    });
    for (const s of old.values()) {
      s.tail = -4;
      s.last = this.lines.length;
      this.#gone.push(s);
    }
    this.text = text;
    this.lines = lines.slice(0, ROWS - 2);
    const n = this.strands.length;
    this.strands.forEach((s, j) => {
      s.colorTo = this.#inks(n > 1 ? j / (n - 1) : 0.5);
      if (s.fresh) s.color = [...s.colorTo];
    });
    this.#arrange();
    this.stir();
  }

  #arrange(): void {
    const space = this.#space;
    if (!space) return;
    const n = this.strands.length;
    const gaps = Math.max(1, this.text.words.length - 1, ...this.lines.slice(0, 80).map((l) => l.length - 1));
    this.fit = measure(this.text.wide, n, space.width, space.most, space.least, gaps);
    const { size, units, rows } = this.fit;
    this.first = space.first + 3.2 * size;
    const left = space.left + (space.width - units * size) / 2;
    this.placed = [this.text.words, ...this.lines].map((words) => place(this.text, words, units, rows));
    this.placed.forEach((p, r) => {
      this.strands.forEach((s, j) => {
        s.to[r] = left + p.x[j]! * size;
        s.rowTo[r] = p.row[j]!;
        if (s.fresh || r < this.#window[0] || r > this.#window[1]) this.#settle(s, r);
      });
    });
    this.strands.forEach((s, j) => {
      const t = n > 1 ? j / (n - 1) : 0.5;
      s.topTo = lerp(s.to[0]!, left + size * (0.6 + t * (units - 1.2)), 0.35);
      if (s.fresh) s.top = s.topTo;
      s.fresh = false;
    });
  }

  #settle(s: Strand, r: number): void {
    s.x[r] = s.to[r]!;
    s.row[r] = s.rowTo[r]!;
    s.v[r] = s.sway[r] = s.swayV[r] = 0;
  }

  /** Puts everything where it is going, drawn in full. */
  rest(): void {
    this.size = this.fit.size;
    this.#gone = [];
    for (const s of this.strands) {
      s.head = 1e9;
      s.top = s.topTo;
      s.color = [...s.colorTo];
      for (let r = 0; r <= this.lines.length; r++) this.#settle(s, r);
    }
  }

  /** How far a line is from the next, where a line's first row stands, and where the last line ends. */
  get pitch(): number {
    return this.size * (PITCH + (this.fit.rows - 1) * INNER);
  }
  y(r: number): number {
    return this.first + r * this.pitch;
  }
  get bottom(): number {
    return this.y(this.lines.length) + ((this.fit.rows - 1) * INNER + 3.6) * this.size;
  }
  /** The line at a height on the page. */
  lineAt(y: number): number {
    return Math.floor((y - this.first + 1.9 * this.size) / this.pitch);
  }

  /** Moves everything on by `dt` seconds, for the part of the page in sight. Returns whether anything still moves. */
  step(dt: number, from: number, to: number): boolean {
    let busy = performance.now() < this.#awake;
    const ease = 1 - Math.exp(-dt * 13);
    this.size = lerp(this.size, this.fit.size, ease);
    if (Math.abs(this.size - this.fit.size) < 0.02) this.size = this.fit.size;
    else busy = true;
    const last = Math.max(this.lines.length, ...this.#gone.map((s) => Math.min(s.last, ROWS - 1)));
    const r0 = Math.max(0, Math.floor((from - this.first) / this.pitch) - 1);
    const r1 = Math.min(last, Math.ceil((to - this.first) / this.pitch) + 1);
    const [w0, w1] = this.#window;
    for (const s of this.strands) for (let r = r0; r <= r1; r++) if (r < w0 || r > w1) this.#settle(s, r);
    this.#window = [r0, r1];
    const steps = Math.max(1, Math.ceil(dt / 0.009));
    const h = dt / steps;
    for (const s of this.strands) {
      for (const i of [0, 1, 2] as const) s.color[i] = lerp(s.color[i], s.colorTo[i], ease);
      s.top = lerp(s.top, s.topTo, ease);
      for (let r = r0; r <= r1; r++) {
        let [x, v, a, av] = [s.x[r]!, s.v[r]!, s.sway[r]!, s.swayV[r]!];
        const goal = s.to[r]!;
        const K = 420 - Math.min(r - r0, 12) * 16;
        const C = 2 * Math.sqrt(K) * 0.74;
        for (let q = 0; q < steps; q++) {
          v += ((goal - x) * K - v * C) * h;
          x += v * h;
          av += (-a * 1500 - av * 9 - v * 5.5) * h;
          a += av * h;
        }
        s.x[r] = x;
        s.v[r] = v;
        s.sway[r] = a;
        s.swayV[r] = av;
        s.row[r] = lerp(s.row[r]!, s.rowTo[r]!, ease);
        busy ||= Math.abs(goal - x) > 0.05 || Math.abs(a) > 0.06 || Math.abs(v) > 1 || Math.abs(av) > 2.4;
      }
      if (s.head < 1e8) {
        s.speed = Math.min(5200, s.speed + 9000 * dt);
        s.head += s.speed * dt;
        busy = true;
        if (s.head > to + 900) s.head = 1e9;
      }
    }
    this.#gone = this.#gone.filter((s) => {
      s.fall += 7000 * dt;
      s.tail += s.fall * dt;
      busy = true;
      return s.tail < to + 80 && s.tail < s.head;
    });
    const lit = this.lit >= 0 ? 1 : 0;
    if (lit) this.#litLast = this.lit;
    this.#litNow = lerp(this.#litNow, lit, 1 - Math.exp(-dt * 12));
    if (Math.abs(this.#litNow - lit) > 0.004) busy = true;
    else this.#litNow = lit;
    return busy;
  }

  /** Sets the strands between two points on the page swinging, as a hand drawn across them would. */
  brush(x0: number, x1: number, y: number, how: number, tell: (letter: number, x: number, how: number) => void): void {
    const r = Math.max(0, this.lineAt(y));
    if (r < this.#window[0] || r > this.#window[1]) return;
    const [lo, hi] = [Math.min(x0, x1), Math.max(x0, x1)];
    if (hi - lo < 0.5) return;
    const over = r ? this.y(r - 1) + 0.3 * this.size : 0;
    const base = this.y(r) - 1.9 * this.size;
    const t = clamp((y - over) / Math.max(1, base - over), 0, 1);
    const e = t * t * (3 - 2 * t);
    for (const s of this.strands) {
      const x = lerp(r ? s.x[r - 1]! : s.top, s.x[r]!, e) + s.sway[r]!;
      if (x < lo || x > hi) continue;
      s.swayV[r]! += Math.sign(x1 - x0) * Math.min(520, 60 + Math.abs(x1 - x0) * 26) * how;
      tell(s.k, x, how);
    }
    this.stir(900);
  }

  /** Sets one strand swinging above its place in a line. */
  touch(strand: number, line: number): void {
    const s = this.strands[strand];
    if (s) s.swayV[line]! += (s.seed > 0.5 ? 1 : -1) * 300;
    this.stir(900);
  }

  /** The strands of a line in the order they are read. */
  order(line: number): number[] {
    const p = this.placed[line];
    return p ? [...p.x.keys()].sort((a, b) => p.row[a]! - p.row[b]! || p.x[a]! - p.x[b]!) : [];
  }

  /** Writes everything in sight into the buffer the renderer takes. Returns how many pieces there are. */
  fill(): number {
    const [r0, r1] = this.#window;
    const S = this.size;
    const all = this.#gone.length ? [...this.#gone, ...this.strands] : this.strands;
    const most = (all.length + 40) * (r1 - r0 + 4) * FLOATS;
    if (this.data.length < most) this.data = new Float32Array(Math.ceil(most * 1.5));
    const d = this.data;
    let o = 0;
    const put = (values: readonly number[]) => {
      d.set(values, o);
      o += FLOATS;
    };
    const lift = (r: number) => (r === this.#litLast ? this.#litNow : -this.#litNow);
    for (let r = r0; r <= r1; r++) {
      const [s1, s0] = [S * (this.placed[r]?.scale ?? 1), S * (this.placed[r - 1]?.scale ?? 1)];
      const y = this.y(r);
      const up = this.y(r - 1);
      for (const s of all) {
        if (r > s.last || r >= ROWS) continue;
        const g = alphabet[s.k]!;
        const by = y + s.row[r]! * INNER * S;
        const uy = r ? up + s.row[r - 1]! * INNER * S : 0;
        const outY = r ? uy + g.out[1] * s0 : 0;
        const inY = by + g.in[1] * s1;
        const endY = by + g.out[1] * s1;
        const at = (h: number) =>
          h <= outY
            ? 0
            : h < inY
              ? ((h - outY) / Math.max(1, inY - outY)) * SPLIT
              : h < endY
                ? SPLIT + ((h - inY) / (endY - inY)) * (1 - SPLIT)
                : 1.01;
        const [a, b] = [at(s.tail), at(s.head)];
        if (b <= a) continue;
        const half = g.w * 0.5;
        put([
          r ? s.x[r - 1]! - half * s0 : s.top, uy, s0, s.x[r]! - half * s1,
          by, s1, s.k, s.sway[r]!,
          ...s.color, 1,
          a, b, s.seed, lift(r),
          s.top, 0, 0, r ? 0 : 1,
        ]); // prettier-ignore
      }
      for (const j of this.placed[r]?.ticks ?? []) {
        // An apostrophe: a mark of the pen that belongs to no strand.
        const s = this.strands[j]!;
        const g = alphabet[s.k]!;
        const by = y + s.row[r]! * INNER * S;
        if (s.head < by) continue;
        put([0, 0, 0, s.x[r]! + (g.w * 0.5 + g.r + 0.06) * s1, by, s1, 26, 0, 0.35, 0.35, 0.37, 1, SPLIT + 0.004, 1.01, 0, lift(r), 0, 0, 0, 0]);
      }
    }
    // The loose ends after the last line.
    for (const s of all) {
      const r = Math.min(s.last, this.lines.length);
      if (r > r1 || r < r0 || !this.placed[r]) continue;
      const g = alphabet[s.k]!;
      const x = s.x[r]! - g.w * 0.5 * S + g.out[0] * S;
      const y = this.y(r) + s.row[r]! * INNER * S + g.out[1] * S;
      const long = (1.4 + 1.6 * s.seed) * S;
      const a = clamp((s.tail - y) / long, 0, 1);
      const b = clamp((s.head - y) / long, 0, 1);
      if (b <= a) continue;
      const swing = s.sway[r]! * 1.4 + (s.seed - 0.5) * S;
      put([
        0, 0, S, x + swing - g.in[0] * S,
        y + long - g.in[1] * S, S, s.k, s.sway[r]! * 0.6,
        ...s.color, 1,
        a * SPLIT, b * (SPLIT - 0.002), s.seed, -this.#litNow,
        x, y, 0, 1,
      ]); // prettier-ignore
    }
    return o / FLOATS;
  }
}
