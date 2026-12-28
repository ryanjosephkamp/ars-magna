/** A picture of a text crossing into one of its anagrams, to keep or to send. */
import { INKS } from './inks.ts';
import { inks, Pen } from './pen.ts';
import { Weave } from './weave.ts';

const [W, H, SCALE] = [1080, 1080, 2];

export async function picture(words: readonly string[], line: readonly string[]): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  const pen = new Pen(canvas);
  pen.size(W, H, SCALE);
  const weave = new Weave(inks(INKS));
  weave.room({ left: 90, width: W - 180, most: 84, least: 26, first: 0 });
  weave.show(words, [line]);
  // The two lines share the height, whatever size their letters came out at.
  const tall = weave.pitch + (weave.fit.rows - 1) * 2.95 * weave.fit.size;
  weave.first = Math.max(3 * weave.fit.size, (H - 120 - tall) / 2 + weave.fit.size * 0.6);
  weave.rest();
  weave.step(0.001, 0, H);
  pen.draw(weave.data, weave.fill(), 0);

  const out = document.createElement('canvas');
  out.width = W * SCALE;
  out.height = H * SCALE;
  const page = out.getContext('2d')!;
  page.drawImage(canvas, 0, 0);
  canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  page.scale(SCALE, SCALE);
  await document.fonts.load('400 34px Literata');
  page.fillStyle = '#1f1f1f';
  page.textBaseline = 'alphabetic';
  const said = `${words.join(' ')} — ${line.join(' ')}`;
  let size = 34;
  do page.font = `400 ${size}px Literata, Georgia, serif`;
  while (page.measureText(said).width > W - 180 && --size > 14);
  page.fillText(said, 90, H - 96);
  page.fillStyle = '#6b6b6b';
  page.font = '400 22px Literata, Georgia, serif';
  page.fillText('Ars Magna', 90, H - 56);
  return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
}
