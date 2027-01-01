import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_QUERY, type ClassName, type NextWord, type Query, type Tier } from '@ars-magna/engine';

import { goOn } from '../lib/goOn.ts';
import { displayRow, displayWord, formsIn } from '../lib/forms.ts';
import type { Dictionary } from '../state/useDictionary.ts';

const FIRST = 18;
const SORTS = { known: 'Best known', ways: 'Most ways to finish', long: 'Longest' } as const;
const PICK = 'h-11 min-w-0 rounded-[10px] border border-rule bg-surface px-2 text-sm text-ink transition-colors duration-150 hover:border-rule-strong sm:h-9';
const figures = (n: string) => BigInt(n).toLocaleString('en-US');

/**
 * What can go next: every word that the letters left can still finish from, with how many ways there are to finish it.
 * Typing the start of a word narrows them. A word that would leave letters nobody can use is not offered.
 */
export function Next({
  letters,
  anagram,
  tier,
  classes,
  dictionary,
  label,
  onChange,
}: {
  /** The characters the anagram has to use. */
  letters: string;
  anagram: string;
  tier: Tier;
  classes: readonly ClassName[];
  dictionary: Dictionary;
  label: string;
  onChange(anagram: string): void;
}) {
  const at = useMemo(() => goOn(letters, anagram), [letters, anagram]);
  const [found, setFound] = useState<{ key: string; ways: string | null; words: readonly NextWord[] } | null>(null);
  const [ends, setEnds] = useState<{ key: string; rows: readonly (readonly string[])[] } | null>(null);
  const [looking, setLooking] = useState(false);
  const [shown, setShown] = useState(FIRST);
  const [long, setLong] = useState(0);
  const [sort, setSort] = useState<keyof typeof SORTS>('known');
  const { next, finish } = dictionary;
  const ready = dictionary.status.state === 'ready';
  const left = at?.left ?? '';
  const query = useMemo<Query>(() => ({ ...DEFAULT_QUERY, input: left, tier, classes }), [left, tier, classes]);
  const key = JSON.stringify(query);
  const latest = useRef(key);
  latest.current = key;

  useEffect(() => {
    setShown(FIRST);
    if (!ready || left.length === 0) return;
    let live = true;
    const timer = setTimeout(() => {
      next(query, 8000).then(
        ({ ways, words }) => live && setFound({ key, ways, words }),
        () => {},
      );
    }, 140);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ready, left, query, key, next]);

  if (!at || left.length === 0 || !ready) return null;
  const begun = (found?.words ?? []).filter((w) => w.word.startsWith(at.begun));
  const lengths = [...new Set(begun.map((w) => w.word.length))].sort((a, b) => a - b);
  const fits = begun.filter((w) => long === 0 || w.word.length === long || !lengths.includes(long));
  if (sort === 'long') fits.sort((a, b) => b.word.length - a.word.length);
  else if (sort === 'ways' && found?.ways !== null) fits.sort((a, b) => { const d = BigInt(b.ways) - BigInt(a.ways); return d > 0n ? 1 : d < 0n ? -1 : 0; });
  const stale = found?.key !== key;
  const forms = formsIn(dictionary.status);
  const add = (words: readonly string[]) => onChange([...at.said, ...words].join(' '));

  return (
    <section aria-label="What fits next" className="mt-8 flex flex-col gap-2 print:hidden">
      <h2 className={label}>
        What fits next{' '}
        {found && (
          <span className="font-normal text-ink-faint" aria-live="polite">
            · {found.ways === null ? 'too many ways to finish to count' : found.ways === '0' ? 'no way to finish' : `${figures(found.ways)} ${found.ways === '1' ? 'way' : 'ways'} to finish`}
          </span>
        )}
      </h2>
      {found && fits.length === 0 && (
        <p className="text-sm text-ink-soft">
          {found.words.length > 0 ? `No word here starts with “${at.begun}”.` : found.ways === null ? 'There are too many letters left to say. Use some, and it will.' : 'These letters make no words of the dictionary you chose. Take a word back.'}
        </p>
      )}
      {begun.length > 8 && (
        <div className="flex gap-2">
          <select aria-label="Length" value={lengths.includes(long) ? long : 0} onChange={(e) => setLong(Number(e.target.value))} className={PICK}>
            <option value={0}>Any length</option>
            {lengths.map((n) => <option key={n} value={n}>{n} letters</option>)}
          </select>
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)} className={PICK}>
            {(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => <option key={k} value={k}>{SORTS[k]}</option>)}
          </select>
        </div>
      )}
      <ul className={`-mx-2 flex flex-wrap transition-opacity duration-150 ${stale ? 'opacity-50' : ''}`}>
        {fits.slice(0, shown).map(({ word, ways }) => (
          <li key={word}>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add([displayWord(forms, word), ''])}
              aria-label={`${displayWord(forms, word)}, ${figures(ways)} ${ways === '1' ? 'way' : 'ways'} to finish`}
              className="flex min-h-11 items-baseline gap-1.5 rounded-md px-2 py-1.5 transition-colors duration-150 hover:bg-accent-wash hover:text-accent"
            >
              <span className="font-display text-xl text-ink">{displayWord(forms, word)}</span>
              <span className="font-mono text-[12.5px] text-ink-faint tabular-nums">{figures(ways)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-x-6">
        {fits.length > shown && (
          <button type="button" onClick={() => setShown(shown + 60)} className={LINK}>
            Show more of {fits.length.toLocaleString('en-US')}
          </button>
        )}
        <button
          type="button"
          disabled={looking || (found !== null && !stale && found.ways === '0')}
          onClick={() => {
            setLooking(true);
            // Spaced out, so that letters that happen to stand as a word are not taken for the text itself and left out.
            finish({ ...query, input: [...left].join(' ') }, 6)
              .then((rows) => latest.current === key && setEnds({ key, rows }))
              .catch(() => {})
              .finally(() => setLooking(false));
          }}
          className={LINK}
        >
          {looking ? 'Finishing…' : 'Finish it for me'}
        </button>
      </div>
      {ends?.key === key && ends.rows.length > 0 && (
        <ul>
          {ends.rows.map((row) => (
            <li key={row.join(' ')}>
              <button type="button" onClick={() => add(displayRow(forms, row))} className="font-display min-h-11 w-full py-1.5 text-left text-xl/snug text-ink transition-colors duration-150 hover:text-accent">
                {at.said.length > 0 && <span className="text-ink-faint">{at.said.join(' ')} </span>}
                {displayRow(forms, row).join(' ')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const LINK = 'min-h-11 text-sm text-ink-soft underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent disabled:opacity-50';
