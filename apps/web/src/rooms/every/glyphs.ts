/** Small lettering for the sheet: every character once, as distances to its edge, so that it is sharp at any size. */

export const STRETCH = ['extra-condensed', 'normal', 'expanded'] as const;
const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789$!@&#%+=*?.,\'';
const EM = 56;
const PAD = 8;
const CELL_W = 88;
const CELL_H = 76;
/** Where the line the letters stand on is in a cell. */
export const BASE = 54;
export const FACE = (stretch: string, size: number) => `750 ${stretch} ${size}px Archivo, sans-serif`;

export type Glyphs = {
  readonly pixels: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** Per stretch, per character: how far it moves the pen, in ems. */
  readonly advance: readonly ReadonlyMap<string, number>[];
  readonly cell: (stretch: number, char: string) => number;
  readonly across: number;
};
export const GLYPH = { EM, PAD, CELL_W, CELL_H };

const FAR = 1e10;
/** The distance transform along one line (Felzenszwalb and Huttenlocher, 2012). */
function line(f: Float64Array, d: Float64Array, v: Int32Array, z: Float64Array, n: number): void {
  let k = 0;
  v[0] = 0;
  z[0] = -FAR;
  z[1] = FAR;
  for (let q = 1; q < n; q++) {
    let s = 0;
    do {
      const r = v[k]!;
      s = (f[q]! - f[r]! + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k]! && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = FAR;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    d[q] = f[v[k]!]! + (q - v[k]!) ** 2;
  }
}

export async function glyphs(): Promise<Glyphs> {
  await Promise.all(STRETCH.map((s) => document.fonts.load(FACE(s, EM), CHARS)));
  const across = 16;
  const many = STRETCH.length * CHARS.length;
  const width = across * CELL_W;
  const height = Math.ceil(many / across) * CELL_H;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [CELL_W, CELL_H];
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.fontKerning = 'none';
  const pixels = new Uint8Array(width * height);
  const n = CELL_W * CELL_H;
  const [out, inn] = [new Float64Array(n), new Float64Array(n)];
  const m = Math.max(CELL_W, CELL_H);
  const [f, d, v, z] = [new Float64Array(m), new Float64Array(m), new Int32Array(m), new Float64Array(m + 1)];
  const spread = (g: Float64Array) => {
    for (let x = 0; x < CELL_W; x++) {
      for (let y = 0; y < CELL_H; y++) f[y] = g[y * CELL_W + x]!;
      line(f, d, v, z, CELL_H);
      for (let y = 0; y < CELL_H; y++) g[y * CELL_W + x] = d[y]!;
    }
    for (let y = 0; y < CELL_H; y++) {
      for (let x = 0; x < CELL_W; x++) f[x] = g[y * CELL_W + x]!;
      line(f, d, v, z, CELL_W);
      for (let x = 0; x < CELL_W; x++) g[y * CELL_W + x] = Math.sqrt(d[x]!);
    }
  };
  const advance = STRETCH.map((stretch, s) => {
    const map = new Map<string, number>();
    c.font = FACE(stretch, EM);
    [...CHARS].forEach((char, i) => {
      map.set(char, c.measureText(char).width / EM);
      c.clearRect(0, 0, CELL_W, CELL_H);
      c.fillText(char, PAD, BASE);
      const data = c.getImageData(0, 0, CELL_W, CELL_H).data;
      for (let p = 0; p < n; p++) {
        const a = data[p * 4 + 3]! / 255;
        out[p] = a === 1 ? 0 : a === 0 ? FAR : Math.max(0, 0.5 - a) ** 2;
        inn[p] = a === 0 ? 0 : a === 1 ? FAR : Math.max(0, a - 0.5) ** 2;
      }
      spread(out);
      spread(inn);
      const at = s * CHARS.length + i;
      const [ox, oy] = [(at % across) * CELL_W, Math.floor(at / across) * CELL_H];
      for (let y = 0; y < CELL_H; y++)
        for (let x = 0; x < CELL_W; x++) {
          const p = y * CELL_W + x;
          pixels[(oy + y) * width + ox + x] = Math.max(0, Math.min(255, 128 + (inn[p]! - out[p]!) * (127 / PAD)));
        }
    });
    map.set(' ', c.measureText(' ').width / EM);
    return map;
  });
  return { pixels, width, height, advance, across, cell: (s, char) => { const i = CHARS.indexOf(char); return i < 0 ? -1 : s * CHARS.length + i; } }; // prettier-ignore
}
