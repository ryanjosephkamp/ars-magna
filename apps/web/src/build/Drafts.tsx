import { useState } from 'react';

import { useCopy } from '../lib/useCopy.ts';
import { readDrafts, writeDrafts } from './drafts.ts';
import type { Pair } from './useHistory.ts';

const LINK = 'min-h-11 text-sm text-ink-soft underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent';

/** Anagrams set aside to come back to, kept in this browser. */
export function Drafts({ now, label, onOpen }: { now: Pair; label: string; onOpen(pair: Pair): void }) {
  const [drafts, setDrafts] = useState(readDrafts);
  const [full, setFull] = useState(false);
  const { copied, copy } = useCopy();
  const put = (next: Pair[]) => {
    setDrafts(next);
    setFull(!writeDrafts(next));
  };
  const is = (d: Pair) => d.text === now.text && d.anagram === now.anagram;
  const kept = drafts.some(is);
  const empty = !now.text.trim() || !now.anagram.trim();
  if (empty && drafts.length === 0) return null;
  return (
    <section aria-label="Drafts" className="mt-10 border-t border-rule pt-6 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <h2 className={label}>
          Drafts <span className="font-normal text-ink-faint">· kept in this browser only</span>
        </h2>
        <div className="flex gap-5">
          {drafts.length > 1 && (
            <button type="button" className={LINK} onClick={() => copy('drafts', drafts.map((d) => `${d.text} → ${d.anagram}`).join('\n'))}>
              {copied === 'drafts' ? 'Copied' : 'Copy all'}
            </button>
          )}
          {!empty && (
            <button type="button" className={LINK} disabled={kept} onClick={() => put([{ text: now.text, anagram: now.anagram }, ...drafts])}>
              {kept ? 'Kept' : 'Keep this one'}
            </button>
          )}
        </div>
      </div>
      {full && <p role="alert" className="text-sm text-accent">This browser won’t keep it: its storage is full or turned off.</p>}
      <ul className="mt-1">
        {drafts.map((d, i) => (
          <li key={`${d.text} ${d.anagram} ${i}`} className="flex items-center gap-3 border-b border-rule">
            <button type="button" onClick={() => onOpen(d)} aria-current={is(d) ? 'true' : undefined} className="group min-h-12 min-w-0 flex-1 py-2 text-left text-[17px]/snug">
              <span className="text-ink-soft">{d.text}</span> <span aria-label="becomes" className="text-ink-faint">→</span> <span className="font-semibold text-ink group-hover:text-accent">{d.anagram}</span>
            </button>
            <button type="button" aria-label={`Remove ${d.anagram}`} onClick={() => put(drafts.filter((_, k) => k !== i))} className="grid size-11 shrink-0 place-items-center rounded-[8px] text-xl text-ink-faint hover:bg-sunken hover:text-ink">×</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
