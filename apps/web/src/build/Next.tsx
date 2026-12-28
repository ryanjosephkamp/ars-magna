import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_QUERY, type ClassName, type NextWord, type Query, type Tier } from '@ars-magna/engine';

import { goOn } from '../lib/goOn.ts';
import type { Dictionary } from '../state/useDictionary.ts';

const FIRST = 18;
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
  const fits = (found?.words ?? []).filter((w) => w.word.startsWith(at.begun));
  const stale = found?.key !== key;
  const add = (words: readonly string[]) => onChange([...at.said, ...words].join(' '));

  return (
    <section aria-label="What fits next" className="mt-8 flex flex-col gap-2 print:hidden">
      <h2 className={label}>
        What fits next{' '}
        {found && (
          <span className="font-mono tracking-normal normal-case" aria-live="polite">
            · {found.ways === null ? 'too many ways to finish to count' : found.ways === '0' ? 'no way to finish' : `${figures(found.ways)} ${found.ways === '1' ? 'way' : 'ways'} to finish`}
          </span>
        )}
      </h2>
      {found && fits.length === 0 && (
        <p className="text-sm text-ink-soft">
          {found.words.length > 0 ? `No word here starts with “${at.begun}”.` : found.ways === null ? 'There are too many letters left to say. Use some, and it will.' : 'These letters make no words of the dictionary you chose. Take a word back.'}
        </p>
      )}
      <ul className={`-mx-2 flex flex-wrap transition-opacity duration-150 ${stale ? 'opacity-50' : ''}`}>
        {fits.slice(0, shown).map(({ word, ways }) => (
          <li key={word}>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add([word, ''])}
              aria-label={`${word}, ${figures(ways)} ${ways === '1' ? 'way' : 'ways'} to finish`}
              className="flex min-h-11 items-baseline gap-1.5 rounded-[2px] px-2 py-1.5 transition-colors duration-150 hover:bg-accent-wash hover:text-accent"
            >
              <span className="font-display text-xl text-ink">{word}</span>
              <span className="font-mono text-[11px] text-ink-faint tabular-nums">{figures(ways)}</span>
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
            finish(query, 6)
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
              <button type="button" onClick={() => add(row)} className="font-display min-h-11 w-full py-1.5 text-left text-xl/snug text-ink transition-colors duration-150 hover:text-accent">
                {at.said.length > 0 && <span className="text-ink-faint">{at.said.join(' ')} </span>}
                {row.join(' ')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const LINK = 'min-h-11 text-sm text-ink-soft underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent disabled:opacity-50';
