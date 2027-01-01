/** The page's three pictures: the dictionary as a field of dots, the table, and the way down the list. */
import type { Rung } from './protocol.ts';
import type { Plan, Table } from './table.ts';

export type Pen = { readonly c: CanvasRenderingContext2D; readonly w: number; readonly h: number; readonly dpr: number };

/** Sets a canvas to the size it has on the page, in the screen's own pixels. */
export function pen(canvas: HTMLCanvasElement, height?: number): Pen {
  const w = canvas.clientWidth;
  const h = height ?? canvas.clientHeight;
  const dpr = Math.min(4, window.devicePixelRatio || 1);
  const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
  if (canvas.width !== pw || canvas.height !== ph) [canvas.width, canvas.height] = [pw, ph];
  const c = canvas.getContext('2d')!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { c, w, h, dpr };
}

/* ---------- the dictionary ---------- */

/** Every word of the dictionary as one dot, A to Z along the rows, in whole pixels of the screen. */
export class Field {
  readonly pitch: number;
  readonly cols: number;
  readonly rows: number;
  readonly #image: ImageData;
  readonly #px: Uint32Array;
  readonly #canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement, readonly many: number) {
    const dpr = Math.min(4, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    let pitch = Math.max(1, Math.floor(Math.sqrt((w * h) / many)) + 1);
    while (pitch > 1 && Math.floor(w / pitch) * Math.floor(h / pitch) < many) pitch--;
    this.pitch = pitch;
    this.cols = Math.floor(w / pitch);
    this.rows = Math.ceil(many / this.cols);
    canvas.width = w;
    canvas.height = Math.min(h, this.rows * pitch);
    canvas.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
    this.#canvas = canvas;
    this.#image = canvas.getContext('2d')!.createImageData(canvas.width, canvas.height);
    this.#px = new Uint32Array(this.#image.data.buffer);
  }
  /** Which word is under a point given as shares of the width and the height. */
  at(x: number, y: number): number {
    const i = Math.floor((y * this.#canvas.height) / this.pitch) * this.cols + Math.min(this.cols - 1, Math.floor((x * this.#canvas.width) / this.pitch));
    return Math.min(this.many - 1, Math.max(0, i));
  }
  /** `color` gives a dot its color, as the bytes A, B, G, and R. */
  draw(color: (i: number) => number): void {
    const { cols, pitch } = this;
    const px = this.#px;
    const wide = this.#canvas.width;
    const dot = pitch > 2 ? pitch - 1 : pitch;
    px.fill(0);
    for (let i = 0; i < this.many; i++) {
      const ink = color(i);
      if (!ink) continue;
      const from = Math.floor(i / cols) * pitch * wide + (i % cols) * pitch;
      for (let y = 0; y < dot; y++) for (let x = 0; x < dot; x++) px[from + y * wide + x] = ink;
    }
    this.#canvas.getContext('2d')!.putImageData(this.#image, 0, 0);
  }
  /** Rings round some of the words, large enough to find. */
  ring(which: readonly number[], color: string): void {
    const c = this.#canvas.getContext('2d')!;
    const dpr = Math.min(4, window.devicePixelRatio || 1);
    c.fillStyle = color;
    for (const i of which) {
      c.beginPath();
      c.arc(((i % this.cols) + 0.5) * this.pitch, (Math.floor(i / this.cols) + 0.5) * this.pitch, 2.1 * dpr, 0, 7);
      c.fill();
    }
  }
}

/* ---------- the table ---------- */

/** One blue, from pale to deep: a box is darker the more ways it has. */
const PALE = [214, 226, 250] as const;
const DEEP = [22, 38, 132] as const;
export function shade(ways: number, most: number): string {
  const t = most <= 1 ? 1 : Math.log(ways) / Math.log(most);
  const mix = (i: 0 | 1 | 2) => Math.round(PALE[i] + (DEEP[i] - PALE[i]) * Math.min(1, 0.06 + 0.94 * t));
  return `rgb(${mix(0)} ${mix(1)} ${mix(2)})`;
}
export const few = (n: number): string => (n < 10000 ? n.toLocaleString('en-US') : n < 1e6 ? `${Math.floor(n / 1000)}K` : n < 1e9 ? `${+(n / 1e6).toPrecision(2)}M` : n < 1e12 ? `${+(n / 1e9).toPrecision(2)}B` : `${+(n / 1e12).toPrecision(2)}T`);

export function drawTable({ c, w, h }: Pen, table: Table, plan: Plan, lit: ReadonlySet<number>, chosen: number | null): void {
  c.clearRect(0, 0, w, h);
  const [bw, bh] = [w / plan.cols, h / plan.rows];
  const gap = Math.min(bw, bh) > 14 ? 1.5 : Math.min(bw, bh) > 5 ? 0.6 : 0;
  const round = Math.min(bw, bh) > 14 ? 3 : 0;
  const most = table.ways[table.size - 1]! || Math.max(1, table.ways.reduce((a, b) => Math.max(a, b), 1));
  const figures = Math.min(bw, bh) > 15;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let box = 0; box < table.size; box++) {
    const spot = plan.place[box]!;
    const x = (spot % plan.cols) * bw;
    const y = Math.floor(spot / plan.cols) * bh;
    const n = table.ways[box]!;
    c.fillStyle = lit.has(box) ? '#f0552b' : n > 0 ? shade(n, most) : 'rgb(255 255 255 / 0.75)';
    if (round) {
      c.beginPath();
      c.roundRect(x + gap / 2, y + gap / 2, bw - gap, bh - gap, round);
      c.fill();
    } else c.fillRect(x, y, bw - gap + 0.4 * +(gap === 0), bh - gap + 0.4 * +(gap === 0));
    if (figures && n > 0) {
      const says = few(n);
      c.font = `650 ${Math.min(bh * 0.52, (bw * 1.5) / Math.max(2, says.length))}px Archivo`;
      c.fillStyle = lit.has(box) || Math.log(n) / Math.log(Math.max(2, most)) > 0.42 ? '#fff' : '#17171c';
      c.fillText(says, x + bw / 2, y + bh / 2 + 0.5);
    }
  }
  const ring = (box: number, color: string) => {
    const spot = plan.place[box]!;
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    const [rw, rh] = [Math.max(9, bw), Math.max(9, bh)];
    c.strokeRect(Math.min(w - rw - 1.5, Math.max(1.5, ((spot % plan.cols) + 0.5) * bw - rw / 2)), Math.min(h - rh - 1.5, Math.max(1.5, (Math.floor(spot / plan.cols) + 0.5) * bh - rh / 2)), rw, rh);
  };
  if (chosen !== null) ring(chosen, '#17171c');
}

/* ---------- the way down the list ---------- */

export const RUNG = 46;
const DROP = 30;
export const ladderHeight = (rungs: number): number => rungs * RUNG + Math.max(0, rungs - 1) * DROP;

/** Each bar is all the anagrams still possible, cut into the words that can come next; the chosen piece opens into the next bar. */
export function drawLadder({ c, w, h }: Pen, rungs: readonly Rung[], ink: string): void {
  c.clearRect(0, 0, w, h);
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  rungs.forEach((rung, r) => {
    const y = r * (RUNG + DROP);
    rung.steps.forEach((s, i) => {
      const [x0, x1] = [s.from * w, s.to * w];
      if (x1 - x0 < 0.25 && i !== rung.chosen) return;
      const on = i === rung.chosen;
      c.globalAlpha = on ? 1 : i % 2 ? 0.62 : 0.42;
      c.fillStyle = on ? ink : '#fff';
      const gap = x1 - x0 > 6 ? 1 : 0;
      c.fillRect(x0, y, Math.max(on ? 2 : 0.3, x1 - x0 - gap), RUNG);
      const size = Math.min(17, ((x1 - x0 - 6) * 1.75) / s.word.length);
      if (size > 8.5) {
        c.globalAlpha = 1;
        c.fillStyle = on ? '#fff' : ink;
        c.font = `700 ${size}px Archivo`;
        c.fillText(s.word, (x0 + x1) / 2, y + RUNG / 2 + 0.5);
      }
    });
    c.globalAlpha = 1;
    const s = rung.steps[rung.chosen]!;
    const [x0, x1] = [s.from * w, Math.max(s.from * w + 2, s.to * w - 1)];
    if (r + 1 === rungs.length) return;
    c.globalAlpha = 0.16;
    c.fillStyle = ink;
    c.beginPath();
    c.moveTo(x0, y + RUNG);
    c.lineTo(x1, y + RUNG);
    c.lineTo(w, y + RUNG + DROP);
    c.lineTo(0, y + RUNG + DROP);
    c.fill();
    c.globalAlpha = 1;
  });
}
