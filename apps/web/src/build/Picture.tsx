import { useEffect, useRef, useState } from 'react';
import type { Reading } from '@ars-magna/engine';

import { handOver } from '../rooms/save.ts';
import { CARD, CARDS, drawCard } from './card.ts';

/** A picture of the anagram to save or send, in one of eight colors. */
export function Picture({ text, anagram, reading, label }: { text: string; anagram: string; reading: Reading; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [card, setCard] = useState(0);
  useEffect(() => {
    if (canvas.current) void drawCard(canvas.current, text, anagram, CARDS[card]!, reading);
  }, [text, anagram, reading, card]);
  return (
    <section aria-label="Picture" className="mt-10 border-t border-rule pt-6 print:hidden">
      <h2 className={label}>Picture</h2>
      <div className="mt-3 grid items-start gap-5 sm:grid-cols-[minmax(0,17rem)_1fr]">
        <canvas ref={canvas} role="img" aria-label={`${text} over ${anagram}, with a line from each letter to where it went`} style={{ aspectRatio: `${CARD.width} / ${CARD.height}` }} className="w-full rounded-[14px] bg-sunken" />
        <div className="space-y-4">
          <div role="group" aria-label="Color" className="flex flex-wrap gap-1.5 sm:gap-2">
            {CARDS.map((c, i) => (
              <button key={c.name} type="button" aria-label={c.name} aria-pressed={i === card} onClick={() => setCard(i)} style={{ background: c.ground }} className={`size-10 rounded-full border transition-shadow duration-150 ${i === card ? 'border-ground shadow-[0_0_0_2.5px_var(--color-ink)]' : 'border-rule-strong'}`} />
            ))}
          </div>
          <button
            type="button"
            className="min-h-11 rounded-[10px] bg-ink px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-accent"
            onClick={() => canvas.current?.toBlob((blob) => { if (blob) void handOver(blob, `${anagram.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) || 'anagram'}.png`); }, 'image/png')}
          >
            Save the picture
          </button>
          <p className="max-w-[22rem] text-[13px] text-ink-faint">1,600 by 2,000 pixels.</p>
        </div>
      </div>
    </section>
  );
}
