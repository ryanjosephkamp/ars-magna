import { INKS } from '../strands/inks.ts';
import { places } from './Moving.tsx';

/** The poem as a picture, every letter in the color it has in the title. */
export async function picture(title: string, poem: readonly (readonly string[])[]): Promise<Blob | null> {
  const wide = 1440;
  const side = 132;
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d')!;
  await Promise.all([document.fonts.load('600 56px Archivo'), document.fonts.load('700 96px Archivo')]);
  const fits = (text: string, most: number) => {
    let size = most;
    for (c.font = `600 ${size}px Archivo`; size > 20 && c.measureText(text).width > wide - 2 * side; c.font = `600 ${size}px Archivo`) size -= 1;
    return size;
  };
  const lines = poem.flat();
  const head = fits(title, 96);
  const body = Math.min(...lines.map((line) => fits(line, 56)));
  const step = body * 1.62;
  const high = Math.round(side + head * 1.2 + step * 0.9 + lines.length * step + (poem.length - 1) * step * 0.6 + side * 1.1);
  canvas.width = wide;
  canvas.height = high;
  c.fillStyle = '#f6f3ed';
  c.fillRect(0, 0, wide, high);
  const letters = title.normalize('NFD').replace(/[^a-z]/gi, '');
  const color = (i: number) => {
    const t = (i / Math.max(1, letters.length - 1)) * (INKS.length - 1);
    const k = Math.min(INKS.length - 2, Math.floor(t));
    return `color-mix(in oklab, ${INKS[k]}, ${INKS[k + 1]} ${Math.round((t - k) * 100)}%)`;
  };
  const put = (text: string, size: number, y: number) => {
    c.font = `600 ${size}px Archivo`;
    const home = places(letters, text.normalize('NFD').replace(/[^a-z]/gi, ''));
    let k = 0;
    [...text].forEach((ch, i) => {
      const letter = /\p{L}/u.test(ch);
      c.fillStyle = letter ? color(home[k++] ?? 0) : '#2b2b2b';
      c.fillText(ch, side + c.measureText(text.slice(0, i)).width, y);
    });
  };
  let y = side + head * 0.8;
  put(title, head, y);
  y += step * 1.7;
  for (const stanza of poem) {
    for (const line of stanza) {
      put(line, body, y);
      y += step;
    }
    y += step * 0.6;
  }
  return new Promise((done) => canvas.toBlob(done, 'image/png'));
}
