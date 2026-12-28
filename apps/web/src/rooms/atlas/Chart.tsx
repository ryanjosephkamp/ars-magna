import { useEffect, useMemo, useRef, useState } from 'react';

import { inks } from '../strands/pen.ts';
import { INKS } from '../strands/inks.ts';
import type { Summary } from './protocol.ts';

const ink = inks(INKS);
/** Lengths past this share the last column. */
const LAST = 20;
const TOP = 11;

type Place = { readonly x: Float32Array; readonly y: Float32Array; readonly at: ReadonlyMap<string, number>; readonly words: readonly string[]; readonly color: Uint8Array };

/** Where each word goes: across by its length, up by its two-word anagrams, spread to show how many are alike. */
function place({ list, counts, common }: Summary): Place {
  const words = list.split('\n');
  const n = words.length;
  const [x, y, color] = [new Float32Array(n), new Float32Array(n), new Uint8Array(n)];
  const height = (c: number) => (c === 0 ? 0 : (Math.log2(c) + 1.4) / TOP);
  const rows = new Map<number, number[]>();
  for (let w = 0; w < n; w++) {
    const column = Math.min(LAST, words[w]!.length);
    y[w] = height(counts[w]!);
    const bin = column * 1000 + Math.round(y[w]! * 240);
    const row = rows.get(bin);
    if (row) row.push(w);
    else rows.set(bin, [w]);
    color[w] = common[w]!;
  }
  // Words with none are a band of their own, with its own measure: there are far more of them.
  const widest = [0, 0];
  const none = (bin: number) => (bin % 1000 === 0 ? 0 : 1);
  for (const [bin, row] of rows) widest[none(bin)] = Math.max(widest[none(bin)]!, row.length);
  for (const [bin, row] of rows) {
    const column = Math.floor(bin / 1000);
    // A crowd is as wide as its size allows, everyday words in the middle of it.
    const wide = 0.92 * (row.length / widest[none(bin)]!) ** 0.42;
    row.sort((a, b) => color[b]! - color[a]!);
    row.forEach((w, i) => {
      const side = i % 2 ? 1 : -1;
      x[w] = (column - 0.5 + (row.length > 1 ? (side * wide * Math.ceil(i / 2)) / row.length : 0)) / LAST;
      // Words with the same count would sit on one line; a little up or down keeps each one visible.
      y[w] = y[w]! + (counts[w]! === 0 ? ((i * 0.618) % 1) * 0.05 - 0.025 : (((i * 0.618) % 1) - 0.5) / 240);
    });
  }
  return { x, y, at: new Map(words.map((w, i) => [w, i])), words, color };
}

/**
 * Every word of the atlas, a dot each: across by length, up by how many two-word anagrams it has. Touching the chart names
 * the nearest word, and the words one letter away from the chosen one are joined to it.
 */
export function Chart({ summary, word, near, onPick }: { summary: Summary; word: string | null; near: readonly string[]; onPick: (word: string) => void }) {
  const placed = useMemo(() => place(summary), [summary]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dots = useRef<{ image: HTMLCanvasElement; key: string } | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0, r: 1 });

  useEffect(() => {
    const page = canvas.current!;
    const watch = new ResizeObserver(() => setSize({ w: page.clientWidth, h: page.clientHeight, r: Math.min(4, devicePixelRatio || 1) }));
    watch.observe(page);
    return () => watch.disconnect();
  }, []);

  const foot = 22;
  const px = (i: number) => 8 + placed.x[i]! * (size.w - 16);
  const py = (i: number) => (size.h - foot) * (0.965 - placed.y[i]! * 0.94);

  useEffect(() => {
    const page = canvas.current!;
    if (size.w === 0) return;
    const { w, h, r } = size;
    const [W, H] = [Math.round(w * r), Math.round(h * r)];
    if (page.width !== W || page.height !== H) Object.assign(page, { width: W, height: H });
    const key = `${W}x${H}`;
    if (dots.current?.key !== key) {
      const image = document.createElement('canvas');
      Object.assign(image, { width: W, height: H });
      const c = image.getContext('2d')!;
      const side = Math.max(2, Math.round(r * 0.7));
      for (let i = 0; i < placed.x.length; i++) {
        const length = Math.min(LAST, placed.words[i]!.length);
        const [cr, cg, cb] = ink(Math.max(0, Math.min(1, (length - 2) / (LAST - 5))));
        c.fillStyle = `rgba(${cr * 255},${cg * 255},${cb * 255},${placed.color[i] ? 0.9 : 0.36})`;
        c.fillRect(Math.round(px(i) * r), Math.round(py(i) * r), side, side);
      }
      dots.current = { image, key };
    }
    const c = page.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    const chosen = word === null ? undefined : placed.at.get(word);
    c.globalAlpha = chosen === undefined && over === null ? 1 : 0.5;
    c.drawImage(dots.current.image, 0, 0);
    c.globalAlpha = 1;
    c.scale(r, r);
    c.font = `${w < 500 ? 10 : 11}px ui-sans-serif, system-ui, sans-serif`;
    c.textAlign = 'center';
    c.fillStyle = '#6f6f6f';
    for (let n = 1; n <= LAST; n += 1) if (w > 700 || (n % 2 === 1 && n < LAST - 1) || n === LAST) c.fillText(n === LAST ? `${n}+` : String(n), 8 + ((n - 0.5) / LAST) * (w - 16), h - 6);
    const name = (i: number, strong: boolean) => {
      const text = placed.words[i]!;
      c.font = `${strong ? 18 : 15}px Literata, Georgia, serif`;
      const wide = c.measureText(text).width;
      const x = Math.max(wide / 2 + 6, Math.min(w - wide / 2 - 6, px(i)));
      const y = Math.max(20, py(i) - 10);
      c.lineWidth = 5;
      c.lineJoin = 'round';
      c.strokeStyle = '#fbfbfb';
      c.strokeText(text, x, y);
      c.fillStyle = strong ? '#b91f1f' : '#161616';
      c.fillText(text, x, y);
    };
    const dot = (i: number, radius: number, color: string) => {
      c.beginPath();
      c.arc(px(i), py(i), radius, 0, 7);
      c.fillStyle = color;
      c.fill();
    };
    if (chosen !== undefined) {
      c.strokeStyle = 'rgba(185,31,31,.45)';
      c.lineWidth = 0.8;
      for (const other of near) {
        const i = placed.at.get(other);
        if (i === undefined) continue;
        c.beginPath();
        c.moveTo(px(chosen), py(chosen));
        c.lineTo(px(i), py(i));
        c.stroke();
        dot(i, 2, '#161616');
      }
      dot(chosen, 4.5, '#b91f1f');
      name(chosen, true);
    }
    if (over !== null && over !== chosen) {
      dot(over, 3.5, '#161616');
      name(over, false);
    }
  });

  const nearest = (event: React.PointerEvent): number | null => {
    const box = canvas.current!.getBoundingClientRect();
    const [mx, my] = [event.clientX - box.left, event.clientY - box.top];
    let best = null;
    let least = 26 * 26;
    for (let i = 0; i < placed.x.length; i++) {
      const dx = px(i) - mx;
      if (dx > 26 || dx < -26) continue;
      const d = dx * dx + (py(i) - my) ** 2 + (placed.color[i] ? 0 : 6);
      if (d < least) [least, best] = [d, i];
    }
    return best;
  };
  const held = useRef(false);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={`${summary.words.toLocaleString('en-US')} words, across by length and up by how many two-word anagrams each one has`}
      className="block h-64 w-full cursor-crosshair touch-pan-y sm:h-[26rem]"
      onPointerDown={(e) => { held.current = true; setOver(nearest(e)); }}
      onPointerMove={(e) => (e.pointerType === 'mouse' || held.current) && setOver(nearest(e))}
      onPointerLeave={() => { held.current = false; setOver(null); }}
      onPointerCancel={() => { held.current = false; setOver(null); }}
      onPointerUp={(e) => {
        held.current = false;
        const i = nearest(e);
        setOver(null);
        if (i !== null) onPick(placed.words[i]!);
      }}
    />
  );
}
