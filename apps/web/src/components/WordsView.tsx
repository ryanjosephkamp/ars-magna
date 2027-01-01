import { useEffect, useMemo, useState } from 'react';
import { totalKind, type NextWord, type Query } from '@ars-magna/engine';

import { share, wordFilter } from '../lib/figures.ts';
import { displayWord, formsIn, NO_FORMS } from '../lib/forms.ts';
import { useCopy } from '../lib/useCopy.ts';
import { useClient } from '../rooms/useClient.ts';

const SORTS = { many: 'Most anagrams', known: 'Best known', long: 'Longest', az: 'A to Z' } as const;
type Sort = keyof typeof SORTS;
const FIRST = 40;
const FIELD = 'h-11 w-full rounded-[10px] border border-rule bg-surface px-2.5 text-base text-ink transition-colors duration-150 hover:border-rule-strong sm:h-[38px] sm:text-sm';

/** Every word that can be part of an anagram of the text, and how many of the anagrams have it. */
export function WordsView({ query, total, own, onOnly, onWithout }: { query: Query; total: string; own: readonly string[] | null; onOnly(word: string): void; onWithout(word: string): void }) {
  const { client, failed } = useClient();
  const forms = client ? formsIn(client.status) : NO_FORMS;
  const key = JSON.stringify(query);
  const [found, setFound] = useState<{ key: string; counted: boolean; words: readonly NextWord[] } | null>(null);
  const [typed, setTyped] = useState('');
  const [long, setLong] = useState(0);
  const [sort, setSort] = useState<Sort>('many');
  const [shown, setShown] = useState(FIRST);
  const [open, setOpen] = useState<string | null>(null);
  const { copied, copy } = useCopy();
  const [twins, setTwins] = useState<{ word: string; all: readonly string[] } | null>(null);
  useEffect(() => {
    if (!client || !open) return;
    let live = true;
    client.spellings(open, query.tier).then((all) => live && setTwins({ word: open, all: all.filter((w) => w !== open) }), () => {});
    return () => { live = false; };
  }, [client, open, query.tier]);

  useEffect(() => {
    if (!client) return;
    let live = true;
    client.next(query, 1e6).then(
      ({ ways, words }) => {
        if (!live) return;
        // The text is never its own anagram, so the row it makes is taken off the words it is made of.
        const mine = new Set(own ?? []);
        const kept = words.map((w) => (w.ways && mine.has(w.word) ? { ...w, ways: String(BigInt(w.ways) - 1n) } : w)).filter((w) => w.ways !== '0');
        setFound({ key, counted: ways !== null, words: kept });
      },
      () => {},
    );
    return () => { live = false; };
  }, [client, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setShown(FIRST), [key, typed, long, sort]);

  const whole = totalKind(total) === 'exact' ? BigInt(total) : null;
  const lengths = useMemo(() => [...new Set((found?.words ?? []).map((w) => w.word.length))].sort((a, b) => a - b), [found]);
  const rows = useMemo(() => {
    const fits = wordFilter(typed);
    const some = (found?.words ?? []).filter((w) => (long === 0 || w.word.length === long) && fits(w.word));
    const az = (a: NextWord, b: NextWord) => (a.word < b.word ? -1 : 1);
    if (sort === 'az') return some.sort(az);
    if (sort === 'long') return some.sort((a, b) => b.word.length - a.word.length || a.price - b.price);
    if (sort === 'many' && found?.counted) return some.sort((a, b) => { const d = BigInt(b.ways) - BigInt(a.ways); return d > 0n ? 1 : d < 0n ? -1 : az(a, b); });
    return some;
  }, [found, typed, long, sort]);
  const most = rows.reduce((m, w) => { const n = w.ways ? BigInt(w.ways) : 0n; return n > m ? n : m; }, 1n);

  if (failed) return <p className="py-8 text-sm text-ink-soft">The dictionary didn’t load. Reload to try again.</p>;
  if (!found) return <p className="py-8 text-sm text-ink-faint">Finding the words…</p>;
  return (
    <div className={`pt-5 transition-opacity duration-150 ${found.key === key ? '' : 'opacity-50'}`}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1.4fr]">
        <label className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
          <span className="text-[13px] font-semibold text-ink-soft">Find a word</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="or, d*y, ?oo?" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} className={`${FIELD} placeholder:text-ink-faint`} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-ink-soft">Length</span>
          <select value={long} onChange={(e) => setLong(Number(e.target.value))} className={FIELD}>
            <option value={0}>Any</option>
            {lengths.map((n) => <option key={n} value={n}>{n} letters</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-ink-soft">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={FIELD}>
            {(Object.keys(SORTS) as Sort[]).map((s) => <option key={s} value={s}>{SORTS[s]}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-3 text-[13px] text-ink-faint" aria-live="polite">
        {rows.length.toLocaleString('en-US')} {rows.length === 1 ? 'word' : 'words'}
        {rows.length !== found.words.length && ` of ${found.words.length.toLocaleString('en-US')}`}
        {found.counted ? ', with how many of the anagrams each is in' : '. There are too many anagrams to say how many each is in'}
        {rows.length > 0 && (
          <>
            {' · '}
            <button type="button" onClick={() => copy('words', rows.map((w) => displayWord(forms, w.word)).join('\n'))} className="underline decoration-rule-strong underline-offset-4 hover:text-accent">
              {copied === 'words' ? 'Copied' : 'Copy them'}
            </button>
          </>
        )}
      </p>
      <ul className="mt-2">
        {rows.slice(0, shown).map((w) => {
          const n = w.ways ? BigInt(w.ways) : null;
          return (
            <li key={w.word} className="border-b border-rule">
              <button type="button" aria-expanded={open === w.word} onClick={() => setOpen(open === w.word ? null : w.word)} className="group grid min-h-12 w-full grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-center gap-4 py-1.5 text-left sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
                <span className="font-display truncate text-xl text-ink transition-colors duration-150 group-hover:text-accent">{displayWord(forms, w.word)}</span>
                {n !== null && (
                  <span className="min-w-0">
                    <span className="flex justify-between gap-2 text-[13px] text-ink-soft">
                      <span className="truncate">{n.toLocaleString('en-US')}</span>
                      {whole !== null && <span className="shrink-0">{share(n, whole)}</span>}
                    </span>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-sunken">
                      <span className="block h-full rounded-full bg-blue" style={{ width: `${Math.max(0.6, Number((n * 1000n) / most) / 10)}%` }} />
                    </span>
                  </span>
                )}
              </button>
              {open === w.word && (
                <div className="pb-3">
                  {twins?.word === w.word && twins.all.length > 0 && <p className="pb-2.5 text-[15px] text-ink-soft">The same letters also spell {twins.all.map((t) => displayWord(forms, t)).join(', ')}.</p>}
                  <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => onOnly(w.word)} className={SMALL}>Show the anagrams with it</button>
                  <button type="button" onClick={() => onWithout(w.word)} className={SMALL}>Leave it out</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length === 0 && <p className="py-6 text-sm text-ink-soft">No word that fits looks like that.</p>}
      {rows.length > shown && (
        <button type="button" onClick={() => setShown(shown + 200)} className={`${SMALL} mt-4`}>Show more</button>
      )}
    </div>
  );
}
const SMALL = 'min-h-11 rounded-[10px] border border-rule bg-surface px-3.5 text-sm text-ink-soft transition-colors duration-150 hover:border-rule-strong hover:text-ink sm:min-h-9';
