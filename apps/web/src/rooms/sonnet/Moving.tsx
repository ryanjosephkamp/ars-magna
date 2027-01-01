import { useLayoutEffect, useRef, type RefObject } from 'react';

import { INKS } from '../strands/inks.ts';

type Spot = { readonly c: string; readonly x: number; readonly y: number; readonly size: number };

/** Where every letter of an element is, measured from another element's corner. */
function spots(el: HTMLElement, from: HTMLElement): Spot[] {
  const corner = from.getBoundingClientRect();
  const size = parseFloat(getComputedStyle(el).fontSize);
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const out: Spot[] = [];
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.textContent ?? '';
    for (let i = 0; i < text.length; i++) {
      if (!/\p{L}/u.test(text[i]!)) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const box = range.getBoundingClientRect();
      out.push({ c: text[i]!, x: box.left - corner.left, y: box.top - corner.top, size });
    }
  }
  return out;
}

/** A color for the letter at `i` of `n`, along the inks. */
export function ink(i: number, n: number): string {
  const t = (i / Math.max(1, n - 1)) * (INKS.length - 1);
  const k = Math.min(INKS.length - 2, Math.floor(t));
  return `color-mix(in oklab, ${INKS[k]}, ${INKS[k + 1]} ${Math.round((t - k) * 100)}%)`;
}

/** Which letter of the title each letter of a line is, so that every one of them is used once. */
export function places(title: string, line: string): number[] {
  const at = new Map<string, number[]>();
  [...title.toLowerCase()].forEach((c, i) => at.set(c, [...(at.get(c) ?? []), i]));
  return [...line.toLowerCase()].map((c) => at.get(c)?.shift() ?? -1);
}

/**
 * A line of verse. When it changes, its letters go to their new places, because they are the same letters; a line that is
 * new comes out of the title.
 */
export function Moving({ text, title, color, wait, source }: { text: string; title: string; color: boolean; wait: number; source: RefObject<HTMLElement | null> }) {
  const line = useRef<HTMLSpanElement>(null);
  const over = useRef<HTMLSpanElement>(null);
  const was = useRef<Spot[] | null>(null);
  const letters = title.normalize('NFD').replace(/[^a-z]/gi, '');

  useLayoutEffect(() => {
    const el = line.current!;
    const layer = over.current!;
    const now = spots(el, el);
    const before = was.current ?? (source.current ? spots(source.current, el) : []);
    was.current = now;
    if (before.length === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const from = places(letters, letters);
    const pool = new Map<string, Spot[]>();
    for (const spot of before) pool.set(spot.c.toLowerCase(), [...(pool.get(spot.c.toLowerCase()) ?? []), spot]);
    const home = places(letters, now.map((s) => s.c).join(''));
    const moves: Animation[] = [];
    layer.replaceChildren(
      ...now.map((spot, i) => {
        const span = document.createElement('span');
        const start = pool.get(spot.c.toLowerCase())?.shift() ?? spot;
        span.textContent = spot.c;
        span.style.cssText = `position:absolute;left:${spot.x}px;top:${spot.y}px;line-height:normal;transform-origin:0 0;color:${ink(home[i]!, from.length)}`;
        moves.push(
          span.animate(
            [{ transform: `translate(${start.x - spot.x}px, ${start.y - spot.y}px) scale(${start.size / spot.size})` }, { transform: 'none' }],
            { duration: 760, delay: wait + i * 6, easing: 'cubic-bezier(0.3, 0.05, 0.15, 1)', fill: 'backwards' },
          ),
        );
        return span;
      }),
    );
    el.style.opacity = '0';
    let live = true;
    const rest = () => {
      if (!live) return;
      live = false;
      el.style.opacity = '';
      layer.replaceChildren();
    };
    Promise.all(moves.map((m) => m.finished)).then(rest, () => {});
    return () => {
      rest();
      for (const move of moves) move.cancel();
    };
    // The line moves when its words do, and for nothing else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const home = color ? places(letters, text.replace(/[^a-z]/gi, '')) : [];
  let k = 0;
  return (
    <span className="relative block">
      <span ref={line} className="block">
        {color ? [...text].map((c, i) => (/[a-z]/i.test(c) ? <span key={i} style={{ color: ink(home[k++]!, letters.length) }}>{c}</span> : c)) : text}
      </span>
      <span ref={over} aria-hidden className="pointer-events-none absolute inset-0 select-none" />
    </span>
  );
}
