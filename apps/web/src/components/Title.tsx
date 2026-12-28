import { useLayoutEffect, useRef, useState } from 'react';

/** The site's name and what it spells: each letter of the one, and the letter of the other it becomes. */
const NAMES = ['Ars Magna', 'Anagrams'] as const;
const TO = [0, 4, 7, 6, 2, 3, 1, 5];

/** The site's name, which is an anagram of what the site is about. Press it, and its letters go and say so. */
export function Title({ show = false }: { show?: boolean }) {
  const [turned, setTurned] = useState(false);
  const box = useRef<HTMLHeadingElement>(null);
  const was = useRef<DOMRect[] | null>(null);

  const spans = () => [...(box.current?.querySelectorAll<HTMLElement>('[data-l]') ?? [])].sort((a, b) => +a.dataset['l']! - +b.dataset['l']!);
  const turn = () => {
    was.current = spans().map((s) => s.getBoundingClientRect());
    setTurned((t) => !t);
  };

  useLayoutEffect(() => {
    const from = was.current;
    if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    spans().forEach((s, i) => {
      const [a, b] = [from[i]!, s.getBoundingClientRect()];
      const [x, y] = [a.left - b.left, a.top - b.top];
      const lift = (i % 2 ? 1 : -1) * Math.min(26, Math.abs(x) * 0.16);
      s.animate(
        [{ transform: `translate(${x}px, ${y}px)` }, { transform: `translate(${x / 2}px, ${y / 2 + lift}px)`, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }, { transform: 'none' }],
        { duration: 620, delay: i * 22, easing: 'cubic-bezier(0.6, 0, 0.8, 0.4)', fill: 'backwards' },
      );
    });
  }, [turned]);

  // Once, for someone who has just arrived and typed nothing: there and back.
  const shown = useRef(false);
  const live = useRef(turn);
  live.current = turn;
  const idle = useRef(show);
  idle.current = show;
  useLayoutEffect(() => {
    if (shown.current || !show || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const there = setTimeout(() => {
      if (!idle.current || shown.current) return;
      shown.current = true;
      live.current();
      setTimeout(() => live.current(), 2100);
    }, 1100);
    return () => clearTimeout(there);
  }, [show]);

  const word = NAMES[turned ? 1 : 0];
  let k = 0;
  return (
    <h1 ref={box} aria-label={NAMES[0]} className="headline text-ink">
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={turn} className="cursor-pointer text-left whitespace-nowrap" title="Rearrange">
        {[...word].map((c) => {
          if (c === ' ') return <span key="gap"> </span>;
          const at = k++;
          const id = turned ? TO.indexOf(at) : at;
          return (
            <span key={id} data-l={id} className="inline-block">
              {c}
            </span>
          );
        })}
      </button>
    </h1>
  );
}
