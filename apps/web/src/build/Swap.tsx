import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_QUERY, type ClassName, type Query, type Tier } from '@ars-magna/engine';

import { displayRow, formsIn } from '../lib/forms.ts';
import { foldText } from '../lib/ledger.ts';
import { freed, mends, put } from '../lib/swap.ts';
import type { Dictionary } from '../state/useDictionary.ts';

const FIRST = 8;

/**
 * Changes some of the words and keeps the rest. The chosen words give their letters back, with any the anagram has not
 * used, and every other way to spell those letters is offered. When the letters do not match, it starts on the one word
 * whose going would let the rest fit.
 */
export function Swap({ letters, anagram, match, tier, classes, dictionary, label, onChange }: { letters: string; anagram: string; match: boolean; tier: Tier; classes: readonly ClassName[]; dictionary: Dictionary; label: string; onChange(anagram: string): void }) {
  const words = useMemo(() => anagram.split(/\s+/).filter(Boolean), [anagram]);
  const broken = !match && freed(letters, words, new Set()).over !== '';
  const [taken, setTaken] = useState<{ of: string; at: ReadonlySet<number> }>({ of: '', at: new Set() });
  const mend = useMemo(() => (broken ? mends(letters, words) : []), [broken, letters, words]);
  // What was chosen counts only for the words it was chosen from.
  const at = useMemo<ReadonlySet<number>>(() => (taken.of === anagram ? taken.at : new Set(mend.slice(0, 1))), [taken, anagram, mend]);
  const { left, over } = useMemo(() => freed(letters, words, at), [letters, words, at]);
  const [many, setMany] = useState(FIRST);
  const [found, setFound] = useState<{ key: string; ways: string | null; rows: readonly (readonly string[])[] } | null>(null);
  // Spaced out, so that letters that happen to stand as a word are not taken for the text itself and left out.
  const query = useMemo<Query>(() => ({ ...DEFAULT_QUERY, input: [...left].join(' '), tier, classes }), [left, tier, classes]);
  const ready = dictionary.status.state === 'ready';
  const asking = at.size > 0 && over === '' && left.length > 0;
  const key = `${JSON.stringify(query)} ${many}`;
  const { next, finish } = dictionary;

  useEffect(() => setMany(FIRST), [left]);
  useEffect(() => {
    if (!ready || !asking) return;
    let live = true;
    const wait = setTimeout(() => {
      void (async () => {
        const { ways } = await next(query, 1);
        const rows = ways === '0' ? [] : await finish(query, many + 1);
        if (live) setFound({ key, ways, rows });
      })().catch(() => {});
    }, 120);
    return () => { live = false; clearTimeout(wait); };
  }, [ready, asking, query, many, key, next, finish]);

  if (words.length === 0 || !ready || (!match && !broken)) return null;
  const now = words.filter((_, i) => at.has(i)).map((w) => foldText(w).letters).join(' ');
  const forms = formsIn(dictionary.status);
  const rows = (found?.key === key ? found.rows : []).filter((r) => r.join(' ') !== now).slice(0, many).map((r) => displayRow(forms, r));
  const ways = found?.key === key && found.ways !== null ? BigInt(found.ways) : null;
  const choose = (i: number) => {
    const next = new Set(at);
    if (!next.delete(i)) next.add(i);
    setTaken({ of: anagram, at: next });
  };
  return (
    <section aria-label="Change some words" className="raised mt-8 flex flex-col gap-3 rounded-[14px] p-4 print:hidden sm:p-5">
      <div>
        <h2 className={label}>{broken ? 'Fix it' : 'Change some words'}</h2>
        <p className="mt-0.5 text-[15px] text-ink-soft">
          {broken ? (mend.length > 0 ? 'Changing one word is enough. The rest stay.' : 'Choose words to change until the rest fit the text.') : 'Choose the words to change. The rest stay.'}
        </p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {words.map((word, i) => (
          <li key={i}>
            <button type="button" aria-pressed={at.has(i)} onClick={() => choose(i)} className={`font-display min-h-11 rounded-[10px] border px-3.5 text-xl transition-colors duration-150 ${at.has(i) ? 'border-ink bg-ink text-white' : 'border-rule bg-ground text-ink hover:border-rule-strong'}`}>
              {word}
            </button>
          </li>
        ))}
      </ul>
      {at.size > 0 && over !== '' && <p className="text-[15px] text-ink-soft">The words that stay need {[...over].join(', ')}, and the text doesn’t have {over.length === 1 ? 'it' : 'them'} to give. Choose another word too.</p>}
      {asking && (
        <>
          <p className="text-[13px] text-ink-faint" aria-live="polite">
            {found?.key !== key ? 'Looking…' : ways === 0n || rows.length === 0 ? `Nothing ${ways === 0n ? '' : 'else '}spells ${[...left].sort().join(' ')}.` : `${ways === null ? 'Many ways' : ways === 1n ? '1 way' : `${ways.toLocaleString('en-US')} ways`} to spell ${[...left].sort().join(' ')}`}
          </p>
          <ul className="-mx-2">
            {rows.map((row) => (
              <li key={row.join(' ')}>
                <button type="button" onClick={() => onChange(put(words, at, row).join(' '))} className="min-h-11 w-full rounded-[8px] px-2 py-1.5 text-left text-xl/snug transition-colors duration-150 hover:bg-sunken">
                  {words.map((word, i) => (i === Math.min(...at) ? <b key={i} className="font-bold text-accent">{row.join(' ')} </b> : at.has(i) ? null : <span key={i} className="text-ink-soft">{word} </span>))}
                </button>
              </li>
            ))}
          </ul>
          {found?.key === key && found.rows.length > many && (
            <button type="button" onClick={() => setMany(many * 4)} className="min-h-11 self-start text-sm text-ink-soft underline decoration-rule-strong underline-offset-4 hover:text-accent">Show more</button>
          )}
        </>
      )}
    </section>
  );
}
