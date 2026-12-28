/** Things whose size everyone knows, drawn flat and true to size beside the anagrams. */
import lands from './lands.json';

type Pen = CanvasRenderingContext2D;
export type Thing = {
  readonly name: string;
  /** How wide and high it is, in meters. */
  readonly w: number;
  readonly h: number;
  /** Draws it about its middle, one unit to the meter. `px` is how many meters a pixel is, for lines that stay thin. */
  readonly draw: (c: Pen, px: number) => void;
  /** Drawn as an outline that shows what is under it. */
  readonly land?: boolean;
};

const box = (c: Pen, x: number, y: number, w: number, h: number, fill: string, r = 0) => {
  c.fillStyle = fill;
  c.beginPath();
  if (r) c.roundRect(x, y, w, h, r);
  else c.rect(x, y, w, h);
  c.fill();
};
const disc = (c: Pen, x: number, y: number, r: number, fill: string) => {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, 7);
  c.fill();
};
const shape = (c: Pen, points: readonly (readonly number[])[], fill: string) => {
  c.fillStyle = fill;
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x!, y!) : c.moveTo(x!, y!)));
  c.closePath();
  c.fill();
};
const [INK, PAPER, RED, BLUE, YELLOW, GREEN] = ['#17171c', '#fffdf8', '#e2401c', '#2440e0', '#ffc82e', '#1c5a41'];

/** A ball in space: its own color, a lit side, and what is drawn on it. */
const ball = (r: number, base: string, on?: (c: Pen) => void) => (c: Pen) => {
  c.save();
  disc(c, 0, 0, r, base);
  c.clip();
  on?.(c);
  c.fillStyle = 'rgb(23 23 28 / 0.2)';
  c.beginPath();
  c.arc(0, 0, r * 1.02, 0, 7);
  c.arc(-r * 0.3, -r * 0.16, r * 1.06, 0, 7, true);
  c.fill('evenodd');
  c.restore();
};
const land = (rings: number[][][]) => (c: Pen, px: number) => {
  c.beginPath();
  for (const ring of rings) {
    ring.forEach(([x, y], i) => (i ? c.lineTo(x! * 1000, y! * 1000) : c.moveTo(x! * 1000, y! * 1000)));
    c.closePath();
  }
  c.fillStyle = 'rgb(255 253 248 / 0.4)';
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 3 * px;
  c.lineJoin = 'round';
  c.stroke();
};
const R = 6.371e6;

export const THINGS: readonly Thing[] = [
  { name: 'a pencil', w: 0.19, h: 0.007, draw: (c) => { box(c, -0.095, -0.0035, 0.012, 0.007, '#f08a86', 0.002); box(c, -0.084, -0.0035, 0.009, 0.007, '#b9b6ad'); box(c, -0.075, -0.0035, 0.146, 0.007, YELLOW); box(c, -0.075, -0.0012, 0.146, 0.0024, '#ffd968'); shape(c, [[0.071, -0.0035], [0.095, 0], [0.071, 0.0035]], '#edd3a4'); shape(c, [[0.088, -0.001], [0.095, 0], [0.088, 0.001]], INK); } }, // prettier-ignore
  { name: 'a person, 5 feet 7', w: 0.52, h: 1.7, draw: (c) => { disc(c, 0, -0.735, 0.115, INK); box(c, -0.26, -0.59, 0.52, 0.76, INK, 0.13); box(c, -0.15, -0.2, 0.135, 1.05, INK, 0.06); box(c, 0.015, -0.2, 0.135, 1.05, INK, 0.06); box(c, -0.16, -0.45, 0.012, 0.6, PAPER); box(c, 0.148, -0.45, 0.012, 0.6, PAPER); } }, // prettier-ignore
  { name: 'a school bus', w: 10.7, h: 3.1, draw: (c) => { box(c, -5.35, -1.55, 9.1, 2.6, YELLOW, 0.35); box(c, 3.2, -0.35, 2.15, 1.4, YELLOW, 0.3); for (let i = 0; i < 8; i++) box(c, -5 + i * 1.06, -1.2, 0.86, 0.85, INK, 0.1); box(c, -5.35, 0.05, 9.4, 0.14, INK); for (const x of [-3.2, 3.6]) { disc(c, x, 1.05, 0.52, INK); disc(c, x, 1.05, 0.22, '#b9b6ad'); } } }, // prettier-ignore
  { name: 'a football field', w: 109.7, h: 48.8, draw: (c) => { box(c, -54.85, -24.4, 109.7, 48.8, GREEN); box(c, -54.85, -24.4, 9.14, 48.8, RED); box(c, 45.71, -24.4, 9.14, 48.8, BLUE); c.strokeStyle = PAPER; c.lineWidth = 0.45; for (let i = 0; i <= 20; i++) { c.beginPath(); c.moveTo(-45.71 + i * 4.571, -24.4); c.lineTo(-45.71 + i * 4.571, 24.4); c.stroke(); } c.lineWidth = 0.9; c.strokeRect(-54.4, -23.95, 108.8, 47.9); } }, // prettier-ignore
  { name: 'the Empire State Building', w: 129, h: 443, draw: (c) => { const g = '#5c5a66'; box(c, -64.5, 195, 129, 26.5, g); box(c, -48, 130, 96, 70, g); box(c, -34, -80, 68, 215, g); box(c, -26, -112, 52, 40, g); box(c, -13, -138, 26, 30, g); shape(c, [[-9, -138], [-3, -168], [3, -168], [9, -138]], g); box(c, -1.6, -221.5, 3.2, 56, g); for (let i = -3; i <= 3; i++) box(c, i * 8.6 - 1.4, -72, 2.8, 262, '#a9a6b4'); } }, // prettier-ignore
  { name: 'the Golden Gate Bridge', w: 2737, h: 260, draw: (c) => { const o = RED; box(c, -1368, 52, 2737, 11, o); for (const x of [-640, 640]) { box(c, x - 19, -130, 11, 260, o); box(c, x + 8, -130, 11, 260, o); for (const y of [-120, -72, -20, 32, 90]) box(c, x - 19, y, 38, 9, o); } c.strokeStyle = o; c.lineWidth = 9; c.beginPath(); c.moveTo(-1368, 50); c.quadraticCurveTo(-900, 10, -640, -126); c.quadraticCurveTo(0, 214, 640, -126); c.quadraticCurveTo(900, 10, 1368, 50); c.stroke(); c.lineWidth = 2.4; for (let x = -620; x <= 620; x += 31) { const t = (x + 640) / 1280; const y = (1 - t) ** 2 * -126 + 2 * t * (1 - t) * 214 + t * t * -126; c.beginPath(); c.moveTo(x, y); c.lineTo(x, 52); c.stroke(); } } }, // prettier-ignore
  { name: 'Mount Everest, from sea level', w: 17000, h: 8849, draw: (c) => { shape(c, [[-8500, 4424], [-5200, 700], [-3900, 1100], [-1500, -2700], [-900, -2300], [0, -4424], [1300, -2500], [2000, -2700], [4300, 500], [5300, 200], [8500, 4424]], '#4a5a86'); shape(c, [[-1500, -2700], [-900, -2300], [0, -4424], [1300, -2500], [2000, -2700], [2900, -1400], [1700, -1700], [900, -800], [200, -1900], [-700, -700], [-1300, -1700], [-2300, -1400]], PAPER); } }, // prettier-ignore
  { name: 'Rhode Island', w: 58000, h: 77000, draw: land(lands.rhode), land: true },
  { name: 'Texas', w: 1244000, h: 1186000, draw: land(lands.texas), land: true },
  { name: 'the lower 48 states', w: 4600000, h: 2900000, draw: land(lands.us), land: true },
  { name: 'the Moon', w: 3.474e6, h: 3.474e6, draw: ball(1.737e6, '#cfccc3', (c) => { for (const [x, y, r] of [[-0.4, -0.35, 0.3], [0.05, -0.42, 0.2], [0.33, -0.2, 0.2], [-0.5, 0.12, 0.24], [0.55, -0.32, 0.11], [0.02, 0.62, 0.1], [0.5, 0.2, 0.13]] as const) disc(c, x * 1.737e6, y * 1.737e6, r * 1.737e6, '#aeaba2'); }) }, // prettier-ignore
  { name: 'the Earth', w: 2 * R, h: 2 * R, draw: ball(R, BLUE, (c) => { c.save(); c.translate(-0.12 * R, -0.42 * R); c.scale(1.16, 1.16); c.beginPath(); for (const [x, y] of lands.us[0]!) c.lineTo(x! * 1000, y! * 1000); c.fillStyle = '#3fa36c'; c.fill(); c.restore(); for (const p of [[[-0.62, -0.62], [-0.2, -0.95], [0.42, -0.86], [0.46, -0.6], [0.2, -0.6], [-0.1, -0.64], [-0.5, -0.56]], [[-0.3, -0.24], [-0.06, -0.16], [0.08, 0.06], [0.3, 0.1], [0.24, 0.02], [0.02, -0.02], [0.02, -0.12], [-0.12, -0.22]], [[0.22, 0.08], [0.5, 0.12], [0.8, 0.34], [0.62, 0.62], [0.46, 0.94], [0.36, 0.9], [0.34, 0.5], [0.18, 0.26]]]) shape(c, p.map(([x, y]) => [x! * R, y! * R]), '#3fa36c'); }) }, // prettier-ignore
  { name: 'Jupiter', w: 1.398e8, h: 1.398e8, draw: ball(6.99e7, '#ecd9b6', (c) => { for (const [y, h, f] of [[-0.62, 0.12, '#cfa77c'], [-0.34, 0.2, '#b9724a'], [0.12, 0.17, '#c4875c'], [0.42, 0.1, '#cfa77c'], [0.68, 0.14, '#bf9a78']] as const) box(c, -7e7, y * 6.99e7, 1.4e8, h * 6.99e7, f); c.fillStyle = RED; c.beginPath(); c.ellipse(2.6e7, 2.3e7, 1.05e7, 6e6, 0, 0, 7); c.fill(); }) }, // prettier-ignore
  { name: 'the Sun', w: 1.3927e9, h: 1.3927e9, draw: (c) => { disc(c, 0, 0, 6.96e8, YELLOW); disc(c, 0, 0, 5.9e8, '#ffd350'); } },
];
