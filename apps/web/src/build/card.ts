import { NO_READING, type Reading } from '@ars-magna/engine';

import { letterMap } from '../lib/letterMap.ts';

/** The colors a picture can have: its ground, its type, and the lines from letter to letter. */
export const CARDS = [
  { name: 'Yellow', ground: '#fccb2f', ink: '#17171c', line: '#17171c' },
  { name: 'Orange', ground: '#f0552b', ink: '#17171c', line: '#ffffff' },
  { name: 'Blue', ground: '#2a45e0', ink: '#ffffff', line: '#fccb2f' },
  { name: 'Pink', ground: '#f49abb', ink: '#17171c', line: '#2a45e0' },
  { name: 'Green', ground: '#14523a', ink: '#ffffff', line: '#f49abb' },
  { name: 'Lilac', ground: '#b7a4f2', ink: '#17171c', line: '#ffffff' },
  { name: 'Black', ground: '#1b1b28', ink: '#ffffff', line: '#f0552b' },
  { name: 'Paper', ground: '#f6f3ed', ink: '#17171c', line: '#f0552b' },
] as const;
export const CARD = { width: 1600, height: 2000 } as const;

/** Breaks words into the given number of lines, the longest as short as it can be. */
export function lines(text: string, many: number): string[] {
  const words = text.trim().split(/\s+/);
  let best: string[] = [words.join(' ')];
  const go = (from: number, made: string[]) => {
    if (made.length === many - 1 || from === words.length) {
      const all = from < words.length ? [...made, words.slice(from).join(' ')] : made;
      if (Math.max(...all.map((l) => l.length)) < Math.max(...best.map((l) => l.length))) best = all;
      return;
    }
    for (let to = from + 1; to <= words.length; to++) go(to, [...made, words.slice(from, to).join(' ')]);
  };
  if (many > 1 && words.length <= 16) go(0, []);
  return best;
}

type Spot = { readonly char: string; readonly x: number; readonly y: number };

/** Sets a text in the lines that let it be largest, and says where each of its characters is. */
function set(c: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number): { size: number; spots: Spot[] } {
  let best = { size: 0, rows: [text] };
  for (let many = 1; many <= 5; many++) {
    const rows = lines(text, many);
    c.font = '760 100px Archivo';
    c.letterSpacing = '-3px';
    const size = Math.min(240, (w / Math.max(...rows.map((r) => c.measureText(r).width))) * 100, h / rows.length / 0.98);
    // Another line has to be worth it: one line lets every letter be joined without crossing the others.
    if (size > best.size * 1.35) best = { size, rows };
  }
  const { size, rows } = best;
  c.font = `760 ${size}px Archivo`;
  c.letterSpacing = `${-0.03 * size}px`;
  const top = y + (h - rows.length * size * 0.98) / 2;
  const spots: Spot[] = [];
  rows.forEach((row, r) => {
    const from = x + (w - c.measureText(row).width) / 2;
    [...row].forEach((char, i) => {
      const before = c.measureText([...row].slice(0, i).join('')).width;
      spots.push({ char, x: from + before, y: top + (r + 0.78) * size * 0.98 });
    });
    if (r + 1 < rows.length) spots.push({ char: ' ', x: from, y: top });
  });
  return { size, spots };
}

/** A picture of a text over its anagram, with a line from each letter to where it went. */
export async function drawCard(canvas: HTMLCanvasElement, text: string, anagram: string, card: (typeof CARDS)[number], reading: Reading = NO_READING): Promise<void> {
  await document.fonts.load('760 100px Archivo');
  const { width, height } = CARD;
  if (canvas.width !== width) [canvas.width, canvas.height] = [width, height];
  const c = canvas.getContext('2d')!;
  c.fillStyle = card.ground;
  c.fillRect(0, 0, width, height);
  c.textBaseline = 'alphabetic';
  const clean = (s: string) => s.trim().replace(/\s+/g, ' ');
  const [a, b] = [clean(text), clean(anagram)];
  const above = set(c, a, 110, 120, width - 220, 700);
  const below = set(c, b, 110, 1120, width - 220, 700);
  const map = letterMap(a, b, reading);
  const middle = (side: typeof above, i: number, foot: boolean): [number, number] => {
    const s = side.spots[i]!;
    c.font = `760 ${side.size}px Archivo`;
    c.letterSpacing = '0px';
    const m = c.measureText(s.char);
    return [s.x + m.width / 2, foot ? s.y + m.actualBoundingBoxDescent + 0.09 * side.size : s.y - m.actualBoundingBoxAscent - 0.09 * side.size];
  };
  c.strokeStyle = card.line;
  c.lineWidth = Math.max(4, 11 - map.links.length * 0.18);
  c.lineCap = 'round';
  for (const link of map.links) {
    const [x0, y0] = middle(above, link.fromChar, true);
    const [x1, y1] = middle(below, link.toChar, false);
    c.beginPath();
    c.moveTo(x0, y0);
    c.bezierCurveTo(x0, y0 + (y1 - y0) * 0.5, x1, y1 - (y1 - y0) * 0.5, x1, y1);
    c.stroke();
  }
  for (const side of [above, below]) {
    c.font = `760 ${side.size}px Archivo`;
    c.letterSpacing = '0px';
    // A rim of the ground round each letter lets the lines pass behind it.
    c.lineJoin = 'round';
    c.lineWidth = side.size * 0.13;
    c.strokeStyle = card.ground;
    for (const s of side.spots) if (s.char !== ' ') c.strokeText(s.char, s.x, s.y);
    c.fillStyle = card.ink;
    for (const s of side.spots) if (s.char !== ' ') c.fillText(s.char, s.x, s.y);
  }
}
