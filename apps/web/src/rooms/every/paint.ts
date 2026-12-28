/** Draws the part of the sheet in view: flat blocks and their small lettering with WebGL, large lettering and things over it. */
import { BASE, FACE, GLYPH, STRETCH, type Glyphs } from './glyphs.ts';
import type { Block, View } from './sheet.ts';
import { THINGS } from './things.ts';

type Rgb = readonly [number, number, number];
const INK: Rgb = [0.09, 0.09, 0.11];
const PAPER: Rgb = [1, 0.992, 0.972];
const GROUND: Rgb = [0.965, 0.953, 0.925];
/** The flat colors, and which of the two inks each carries. */
const HUES: readonly (readonly [Rgb, Rgb])[] = [
  [[0.945, 0.33, 0.165], INK], [[0.145, 0.25, 0.88], PAPER], [[1, 0.79, 0.19], INK], [[0.09, 0.09, 0.11], PAPER],
  [[0.975, 0.61, 0.735], INK], [[0.09, 0.325, 0.235], PAPER], [[0.715, 0.655, 0.95], INK], [[0.6, 0.71, 0.965], INK],
]; // prettier-ignore

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }; // prettier-ignore

const RECT = `#version 300 es
in vec2 at; in vec4 box; in vec4 color; in float round_; uniform vec2 size; out vec2 p; out vec4 tint; flat out vec2 half_; flat out float r;
void main(){ half_=box.zw*.5; r=min(round_,min(half_.x,half_.y)); p=(at-.5)*(box.zw+2.); tint=color; vec2 q=box.xy+half_+p; gl_Position=vec4(q/size*vec2(2,-2)+vec2(-1,1),0,1); }`;
const RECT_INK = `#version 300 es
precision highp float; in vec2 p; in vec4 tint; flat in vec2 half_; flat in float r; out vec4 o;
void main(){ vec2 q=abs(p)-half_+r; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r; float a=tint.a*clamp(.5-d,0.,1.); o=vec4(tint.rgb*a,a); }`;
const TYPE = `#version 300 es
in vec2 at; in vec4 box; in vec4 color; in float cell; uniform vec2 size; uniform vec3 sheet; out vec2 uv; out vec4 tint;
void main(){ float c=mod(cell,sheet.x); float r=floor(cell/sheet.x); uv=(vec2(c,r)+at)*vec2(${GLYPH.CELL_W},${GLYPH.CELL_H})/sheet.yz; tint=color; vec2 q=box.xy+at*box.zw; gl_Position=vec4(q/size*vec2(2,-2)+vec2(-1,1),0,1); }`;
const TYPE_INK = `#version 300 es
precision highp float; in vec2 uv; in vec4 tint; uniform sampler2D map; out vec4 o;
void main(){ float d=texture(map,uv).r-.502; float w=fwidth(d)*.7; float a=tint.a*smoothstep(-w,w,d); o=vec4(tint.rgb*a,a); }`;

class Batch {
  data = new Float32Array(9 * 4096);
  n = 0;
  add(x: number, y: number, w: number, h: number, c: Rgb, a: number, last: number): void {
    if ((this.n + 1) * 9 > this.data.length) { const more = new Float32Array(this.data.length * 2); more.set(this.data); this.data = more; } // prettier-ignore
    const o = this.n++ * 9;
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = w; d[o + 3] = h; d[o + 4] = c[0]; d[o + 5] = c[1]; d[o + 6] = c[2]; d[o + 7] = a; d[o + 8] = last; // prettier-ignore
  }
}

type Said = { readonly text: string; readonly x: number; readonly y: number; readonly size: number; readonly stretch: number; readonly ink: Rgb; readonly alpha: number };

export type Seen = { /** Blocks in view that have not been divided yet, and slips not yet read, largest first. */ readonly ask: Block[]; readonly read: Block[]; /** Whether a block is still opening or closing. */ readonly moving: boolean };

export class Painter {
  #gl: WebGL2RenderingContext;
  #over: CanvasRenderingContext2D;
  #rects = new Batch();
  #type = new Batch();
  #programs: { rect: WebGLProgram; type: WebGLProgram };
  #arrays: { rect: WebGLVertexArrayObject; type: WebGLVertexArrayObject };
  #buffer: WebGLBuffer;
  #fits = new Map<string, { size: number; stretch: number; wide: number }>();
  #big: Said[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, private readonly top: HTMLCanvasElement, private readonly glyphs: Glyphs) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    const over = top.getContext('2d');
    if (!gl || !over) throw new Error('this browser has no WebGL');
    this.#gl = gl;
    this.#over = over;
    const program = (v: string, f: string) => {
      const p = gl.createProgram()!;
      for (const [kind, code] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) { const s = gl.createShader(kind)!; gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(p, s); } // prettier-ignore
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'the drawing code did not link');
      return p;
    };
    this.#programs = { rect: program(RECT, RECT_INK), type: program(TYPE, TYPE_INK) };
    const corner = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, corner);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.#buffer = gl.createBuffer()!;
    const array = (p: WebGLProgram, last: string) => {
      const a = gl.createVertexArray()!;
      gl.bindVertexArray(a);
      gl.bindBuffer(gl.ARRAY_BUFFER, corner);
      const at = gl.getAttribLocation(p, 'at');
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
      for (const [name, n, from] of [['box', 4, 0], ['color', 4, 16], [last, 1, 32]] as const) { const l = gl.getAttribLocation(p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 36, from); gl.vertexAttribDivisor(l, 1); } // prettier-ignore
      return a;
    };
    this.#arrays = { rect: array(this.#programs.rect, 'round_'), type: array(this.#programs.type, 'cell') };
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, glyphs.width, glyphs.height, 0, gl.RED, gl.UNSIGNED_BYTE, glyphs.pixels);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Leaves the ground bare. */
  clear(): void {
    this.#gl.clearColor(...GROUND, 1);
    this.#gl.clear(this.#gl.COLOR_BUFFER_BIT);
    this.#over.clearRect(0, 0, this.top.width, this.top.height);
  }

  #width(text: string, stretch: number): number {
    const map = this.glyphs.advance[stretch]!;
    let w = 0;
    for (const c of text) w += map.get(c) ?? 0.5;
    return w - text.length * 0.018;
  }

  /** The widest setting of a word that fills a block. */
  #fit(text: string, w: number, h: number, high = 0.78): { size: number; stretch: number; wide: number } {
    const key = `${text} ${Math.round((w / h) * 12)} ${high}`;
    let best = this.#fits.get(key);
    if (!best) {
      best = { size: 0, stretch: 0, wide: 0 };
      for (let s = 0; s < STRETCH.length; s++) {
        const wide = this.#width(text, s);
        const size = Math.min((w * 0.88) / wide, h * high);
        if (size > best.size * (s === 2 ? 1 : 1.0001) - (s === 2 && best.size > 0 ? best.size * 0.001 : 0)) best = { size, stretch: s, wide };
      }
      best = { ...best, size: best.size / w };
      if (this.#fits.size > 20000) this.#fits.clear();
      this.#fits.set(key, best);
    }
    return { ...best, size: Math.min(best.size * w, h * high) };
  }

  #say(text: string, x: number, y: number, size: number, stretch: number, ink: Rgb, alpha: number, big: number): void {
    if (alpha < 0.02) return;
    if (size > big) {
      this.#big.push({ text, x, y, size, stretch, ink, alpha });
      return;
    }
    const k = size / GLYPH.EM;
    const map = this.glyphs.advance[stretch]!;
    for (const c of text) {
      const cell = this.glyphs.cell(stretch, c);
      if (cell >= 0) this.#type.add(x - GLYPH.PAD * k, y - BASE * k, GLYPH.CELL_W * k, GLYPH.CELL_H * k, ink, alpha, cell);
      x += ((map.get(c) ?? 0.5) - 0.018) * size;
    }
  }

  #seen = { x: 0, y: 0, w: 0 };
  #still = 0;
  /** Whether anything is on the upper canvas, so an empty one is left alone. */
  #inked = true;

  /** How a word is written: `dont` with its apostrophe. */
  spelled = (word: string): string => word;

  /** Draws the sheet as seen from `view`. `mark` is the slip that was asked for, and `near` where the things stand about. */
  draw(sheet: Block, view: View, width: number, height: number, dpr: number, mark: Block | null, near: { x: number; y: number }, middle: number, elapsed: number): Seen {
    const step = Math.min(1, elapsed / 230);
    let moving = false;
    const { canvas, top } = this;
    const gl = this.#gl;
    const [W, H] = [Math.round(width * dpr), Math.round(height * dpr)];
    for (const c of [canvas, top]) if (c.width !== W || c.height !== H) [c.width, c.height] = [W, H];
    const k = W / view.w;
    const [ox, oy] = [W / 2 - view.x * k, middle * dpr - view.y * k];
    this.#rects.n = this.#type.n = 0;
    this.#big = [];
    const ask: { b: Block; a: number }[] = [];
    const read: { b: Block; a: number }[] = [];
    // Large letters are drawn exactly once the view has been still for a moment. While it moves, the small lettering is
    // enlarged instead: only its corners are softer, and it costs nothing per frame.
    const at = performance.now();
    if (view.x !== this.#seen.x || view.y !== this.#seen.y || view.w !== this.#seen.w) [this.#seen, this.#still] = [{ x: view.x, y: view.y, w: view.w }, at];
    const still = at - this.#still > 130;
    if (!still) moving = true;
    const big = still ? 78 * Math.max(1, dpr * 0.6) : 1100 * dpr;

    const paint = (b: Block, alpha: number, speak = 1) => {
      const [x, y, w, h] = [ox + b.x * k, oy + b.y * k, b.w * k, b.h * k];
      if (x > W || y > H || x + w < 0 || y + h < 0 || w < 0.35 || h < 0.35) return;
      const span = Math.sqrt(w * h) / dpr;
      const one = b.ways === 1n;
      if (!one && !b.under && !b.asked && span > 86) ask.push({ b, a: span });
      if (span > 172) b.wide = true;
      else if (span < 148) b.wide = false;
      const goal = one || !b.under ? 0 : b.up === null || b.wide ? 1 : 0;
      const was = b.up === null ? 1 : (b.open ?? goal);
      const now = goal > was ? Math.min(goal, was + step) : Math.max(goal, was - step);
      if (now !== goal) moving = true;
      b.open = b.under ? now : 0;
      const opened = smooth(0, 1, b.open);
      if (opened < 1 && b.up !== null) {
        const [hue, on] = HUES[b.hue]!;
        const small = Math.min(w, h);
        const gap = Math.min(1.1 * dpr, small * 0.035);
        const paper = one ? smooth(34, 120, span) : 0;
        const tint = mix(b.shade > 0 ? mix(hue, PAPER, b.shade) : mix(hue, INK, -b.shade), PAPER, paper);
        const ink = paper > 0.5 ? INK : on === PAPER && b.shade > 0.26 ? INK : on === INK && b.hue !== 2 && b.shade < -0.28 ? PAPER : on;
        this.#rects.add(x + gap, y + gap, w - 2 * gap, h - 2 * gap, tint, alpha, Math.min(5 * dpr, small * 0.09));
        if (small > 9 * dpr) {
          const seen = alpha * speak * (1 - smooth(0, 0.55, opened)) * smooth(9, 15, small / dpr);
          if (one) {
            if (!b.says && !b.asked && span > 52) read.push({ b, a: span });
            const words = b.says;
            if (words) this.#slip(words.map(this.spelled), x, y, w, h, ink, seen * smooth(50, 74, span), big);
            else this.#word(this.spelled(b.word), 0n, x, y, w, h, ink, seen * (1 - smooth(60, 80, span)), dpr, big);
          } else this.#word(this.spelled(b.word), b.ways, x, y, w, h, ink, seen, dpr, big);
        }
      }
      if (opened > 0) for (const c of b.under!) paint(c, alpha * opened, smooth(0.35, 1, opened));
    };
    paint(sheet, 1);

    if (mark) {
      const [x, y, w, h] = [ox + mark.x * k, oy + mark.y * k, mark.w * k, mark.h * k];
      const grow = Math.max(0, 13 * dpr - Math.min(w, h)) / 2;
      const c = this.#over;
      this.#wipe(W, H);
      this.#things(k, ox, oy, near, sheet, W, H, dpr);
      this.#inked = true;
      c.strokeStyle = '#fffdf8';
      c.lineWidth = 6.5 * dpr;
      const ring = () => { c.beginPath(); c.roundRect(x - grow, y - grow, w + 2 * grow, h + 2 * grow, 6 * dpr); c.stroke(); }; // prettier-ignore
      ring();
      c.strokeStyle = '#17171c';
      c.lineWidth = 3 * dpr;
      ring();
    } else {
      this.#wipe(W, H);
      this.#things(k, ox, oy, near, sheet, W, H, dpr);
    }

    gl.viewport(0, 0, W, H);
    gl.clearColor(...GROUND, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    for (const kind of ['rect', 'type'] as const) {
      const batch = kind === 'rect' ? this.#rects : this.#type;
      if (!batch.n) continue;
      const p = this.#programs[kind];
      gl.useProgram(p);
      gl.bindVertexArray(this.#arrays[kind]);
      gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.n * 9), gl.STREAM_DRAW);
      gl.uniform2f(gl.getUniformLocation(p, 'size'), W, H);
      if (kind === 'type') gl.uniform3f(gl.getUniformLocation(p, 'sheet'), this.glyphs.across, this.glyphs.width, this.glyphs.height);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.n);
    }
    const largest = (l: { b: Block; a: number }[]) => l.sort((p, q) => q.a - p.a).map((e) => e.b);
    return { ask: largest(ask), read: largest(read), moving };
  }

  #wipe(W: number, H: number): void {
    if (this.#inked) this.#over.clearRect(0, 0, W, H);
    this.#inked = this.#big.length > 0;
  }

  #word(word: string, ways: bigint, x: number, y: number, w: number, h: number, ink: Rgb, alpha: number, dpr: number, big: number): void {
    if (alpha < 0.02) return;
    const tall = ways > 1n && h > 62 * dpr && w > 64 * dpr;
    const room = tall ? h - 19 * dpr : h;
    const { size, stretch, wide } = this.#fit(word, w, room);
    if (size < 7 * dpr) return;
    this.#say(word, x + (w - wide * size) / 2, y + room / 2 + size * 0.26 + (tall ? 3 * dpr : 0), size, stretch, ink, alpha, big);
    if (tall) {
      const text = ways.toLocaleString('en-US');
      const s = Math.min(13 * dpr, (w * 0.86) / this.#width(text, 1));
      if (s > 7 * dpr) this.#say(text, x + (w - this.#width(text, 1) * s) / 2, y + h - 10 * dpr, s, 1, ink, alpha, big);
    }
  }

  /** An anagram on its slip, on as many lines as let it be largest. */
  #slip(words: readonly string[], x: number, y: number, w: number, h: number, ink: Rgb, alpha: number, big: number): void {
    if (alpha < 0.02) return;
    let best: { lines: string[]; size: number; stretch: number } | null = null;
    const total = words.join(' ').length;
    for (let n = 1; n <= Math.min(5, words.length); n++) {
      const lines: string[] = [''];
      for (const word of words) {
        const last = lines.length - 1;
        if (lines[last] && lines[last]!.length + word.length > total / n + 1 && lines.length < n) lines.push(word);
        else lines[last] = lines[last] ? `${lines[last]} ${word}` : word;
      }
      const long = lines.reduce((a, b) => (this.#width(b, 1) > this.#width(a, 1) ? b : a));
      const { size, stretch } = this.#fit(long, w * 0.96, h / lines.length, 0.66);
      if (!best || size > best.size) best = { lines, size, stretch };
    }
    const { lines, size, stretch } = best!;
    const step = size * 1.06;
    lines.forEach((l, i) => this.#say(l, x + (w - this.#width(l, stretch) * size) / 2, y + h / 2 + size * 0.27 + (i - (lines.length - 1) / 2) * step, size, stretch, ink, alpha, big));
  }

  #things(k: number, ox: number, oy: number, near: { x: number; y: number }, sheet: Block, W: number, H: number, dpr: number): void {
    const c = this.#over;
    for (const t of this.#big) {
      c.font = FACE(STRETCH[t.stretch]!, t.size);
      c.fontKerning = 'none';
      c.letterSpacing = `${-0.018 * t.size}px`;
      c.fillStyle = `rgb(${t.ink.map((v) => Math.round(v * 255)).join(' ')} / ${t.alpha})`;
      c.fillText(t.text, t.x, t.y);
    }
    c.letterSpacing = '0px';
    const tags: { name: string; x: number; y: number; alpha: number }[] = [];
    const side = Math.max(sheet.w, sheet.h);
    let past = 0;
    let right = sheet.x + sheet.w;
    THINGS.forEach((t, i) => {
      const long = Math.max(t.w, t.h);
      let [x, y] = [0, 0];
      if (long > side * 0.62) {
        // Too large to lie on the sheet: beside it, standing on the same line. The first two are enough.
        if (t.land && long < side * 1.7) [x, y] = [sheet.x + sheet.w / 2, sheet.y + sheet.h / 2];
        else {
          if (past++ > 1) return;
          x = right + side * 0.08 + t.w / 2;
          y = sheet.y + sheet.h - t.h / 2;
          right = x + t.w / 2;
        }
      } else {
        const angle = (i % 2 ? 2.55 : -0.62) + (i % 3) * 0.16;
        const away = long * 0.86;
        x = Math.max(sheet.x + t.w / 2, Math.min(sheet.x + sheet.w - t.w / 2, near.x + Math.cos(angle) * away));
        y = Math.max(sheet.y + t.h / 2, Math.min(sheet.y + sheet.h - t.h / 2, near.y + Math.sin(angle) * away));
        // Never over the slip itself.
        if (Math.abs(x - near.x) < t.w * 0.55 && Math.abs(y - near.y) < t.h * 0.55) y = near.y + (y >= near.y && near.y + t.h * 1.2 < sheet.y + sheet.h ? 1 : -1) * t.h * 0.62;
      }
      const px = (long * k) / dpr;
      const seen = smooth(15, 34, px) * (1 - smooth(820, 1700, px));
      if (seen < 0.02) return;
      const [sx, sy] = [ox + x * k, oy + y * k];
      const [hw, hh] = [(t.w * k) / 2, (t.h * k) / 2];
      if (sx - hw > W || sx + hw < 0 || sy - hh > H || sy + hh < 0) return;
      this.#inked = true;
      c.save();
      c.globalAlpha = seen;
      c.translate(sx, sy);
      c.scale(k, k);
      t.draw(c, dpr / k);
      c.restore();
      tags.push({ name: t.name, x: sx, y: t.land ? sy : sy + hh + 17 * dpr, alpha: seen * smooth(22, 48, px) });
    });
    c.font = `600 ${13.5 * dpr}px Archivo, sans-serif`;
    c.fontKerning = 'auto';
    for (const t of tags) {
      const w = c.measureText(t.name).width + 15 * dpr;
      const x = Math.max(8 * dpr, Math.min(W - w - 8 * dpr, t.x - w / 2));
      c.globalAlpha = t.alpha;
      c.fillStyle = '#fffdf8';
      c.beginPath();
      c.roundRect(x, t.y - 12 * dpr, w, 24 * dpr, 6 * dpr);
      c.fill();
      c.fillStyle = '#17171c';
      c.fillText(t.name, x + 7.5 * dpr, t.y + 4.7 * dpr);
      c.globalAlpha = 1;
    }
  }
}
