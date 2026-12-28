import { useEffect, useState, type ReactNode } from 'react';

import { useCopy } from '../../lib/useCopy.ts';
import { Press, Room, TextLine } from '../Room.tsx';
import { handOver } from '../save.ts';
import { Chart } from './Chart.tsx';
import { ATLAS_DATASET } from '../../dataset.ts';
import { csv, PLAIN, QUESTIONS, sql, TABLES, WAYS, type Asked } from './lists.ts';
import type { Found, List, Order, Spec, Steps, Table } from './protocol.ts';
import { ask, useAsk } from './useAtlas.ts';

type View = 'look' | 'ask' | 'list' | 'way';
type Place = { readonly view: View; readonly word: string; readonly question: string; readonly spec: Spec; readonly from: string; readonly to: string };

const START: Place = { view: 'look', word: 'dormitory', question: '', spec: PLAIN, from: 'love', to: 'hate' };
const VIEWS: readonly (readonly [View, string])[] = [['look', 'Look up'], ['ask', 'Ask'], ['list', 'Make a list'], ['way', 'Connect']];
const figures = (n: number) => n.toLocaleString('en-US');
const many = (n: number, one: string, more = `${one}s`) => `${figures(n)} ${n === 1 ? one : more}`;

/** The page's address keeps what is on it, so that a link shows the same thing. */
function fromAddress(): Place {
  const params = new URLSearchParams(location.hash.slice(1));
  const get = (key: string) => params.get(key);
  if (get('q')) return { ...START, view: 'ask', question: get('q')! };
  if (get('from')) return { ...START, view: 'way', from: get('from')!, to: get('to') ?? '' };
  if (get('list')) {
    const table = TABLES.find((t) => t.table === get('list'))?.table ?? 'two';
    const number = (key: string, or: number) => Math.max(1, Math.min(60, Number(get(key)) || or));
    return {
      ...START,
      view: 'list',
      spec: { table, min: number('min', 1), max: number('max', 60), has: get('has') ?? '', starts: get('starts') ?? '', ends: get('ends') ?? '', using: get('using') ?? '', common: get('common') === '1', uncut: get('uncut') === '1', clue: get('clue') === '1', alone: get('alone') === '1', order: (['best', 'most', 'longest', 'a-z'] as const).find((o) => o === get('order')) ?? 'best' },
    };
  }
  if (get('ask') !== null) return { ...START, view: 'ask' };
  return { ...START, word: get('w') ?? START.word };
}

function toAddress(place: Place): string {
  const params = new URLSearchParams();
  if (place.view === 'look') params.set('w', place.word);
  else if (place.view === 'way') {
    params.set('from', place.from);
    params.set('to', place.to);
  } else if (place.view === 'ask') params.set(place.question ? 'q' : 'ask', place.question);
  else {
    const { table, ...rest } = place.spec;
    params.set('list', table);
    for (const [key, value] of Object.entries(rest)) if (value !== '' && value !== false) params.set(key, value === true ? '1' : String(value));
  }
  return `#${params}`;
}

export function Atlas() {
  const [place, setPlace] = useState(fromAddress);
  const summary = useAsk({ k: 'open' });
  const found = useAsk(place.view === 'look' && /[a-z]/i.test(place.word) ? { k: 'look', text: place.word } : null, 120);

  useEffect(() => {
    const back = () => setPlace(fromAddress());
    addEventListener('popstate', back);
    addEventListener('hashchange', back);
    return () => {
      removeEventListener('popstate', back);
      removeEventListener('hashchange', back);
    };
  }, []);

  /** Goes somewhere: typing changes the address it is at, and choosing something makes one to come back from. */
  const go = (change: Partial<Place>, typed = false) => {
    const next = { ...place, ...change };
    history[typed ? 'replaceState' : 'pushState'](null, '', toAddress(next));
    setPlace(next);
  };
  const look = (word: string) => {
    go({ view: 'look', word });
    document.getElementById('atlas')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const all = summary.answer;
  return (
    <Room wide name="Atlas" lead={all ? `${figures(all.words)} words, and every one-word and two-word anagram between them. ${figures(all.two)} are two words long.` : 'Every one-word and two-word anagram between the words of English.'}>
      <div id="atlas" className="mx-auto max-w-6xl scroll-mt-4 px-6 pt-8">
        <div role="tablist" aria-label="Ways in" className="grid grid-cols-2 gap-2 sm:flex">
          {VIEWS.map(([view, name]) => (
            <button key={view} type="button" role="tab" aria-selected={place.view === view} onClick={() => go({ view })} className={`min-h-11 rounded-[10px] border px-5 py-2 text-sm whitespace-nowrap transition-colors duration-150 ${place.view === view ? 'border-accent bg-accent-wash text-accent' : 'border-rule bg-surface text-ink-soft hover:border-rule-strong hover:text-ink'}`}>
              {name}
            </button>
          ))}
        </div>
        {summary.failed && <p className="mt-6 text-base text-accent">The atlas did not arrive. Check the connection and reload.</p>}

        {place.view === 'look' && (
          <>
            <div className="mt-8">
              <TextLine label="A word or a phrase" value={place.word} onChange={(word) => go({ word }, true)} />
            </div>
            <div className="-mx-6 mt-6 sm:mx-0">
              {all ? (
                <Chart summary={all} word={found.answer?.word ?? null} near={found.answer?.word ? [...found.answer.more, ...found.answer.less].flatMap((s) => s.words) : NONE} onPick={look} />
              ) : (
                <div className="h-64 sm:h-[26rem]" />
              )}
            </div>
            <p className="mt-2 text-xs text-ink-faint">Each dot is a word: farther right, more letters; higher up, more two-word anagrams. Strong dots are everyday words. Touch one.</p>
            <div aria-live="polite" className={`transition-opacity duration-150 ${found.busy && found.answer ? 'opacity-50' : ''}`}>
              {found.answer ? <Entry found={found.answer} onPick={look} /> : <p className="mt-10 min-h-60 text-base text-ink-faint">{summary.failed ? '' : found.busy ? 'Opening the atlas…' : 'Type a word.'}</p>}
            </div>
          </>
        )}
        {place.view === 'ask' && <Questions chosen={place.question} onChoose={(question) => go({ question })} onPick={look} onOpen={(spec) => go({ view: 'list', spec })} />}
        {place.view === 'list' && <Composer spec={place.spec} onChange={(change) => go({ spec: { ...place.spec, ...change } }, true)} onPick={look} />}
        {place.view === 'way' && <Way from={place.from} to={place.to} onChange={(change, typed) => go(change, typed)} onPick={look} />}

        <About />
      </div>
    </Room>
  );
}

const NONE: readonly string[] = [];

function Label({ children }: { children: ReactNode }) {
  return <h2 className="text-[13px] font-semibold text-ink-soft">{children}</h2>;
}

function Word({ children, onPick, className = '' }: { children: string; onPick: (word: string) => void; className?: string }) {
  return (
    <button type="button" onClick={() => onPick(children)} className={`cursor-pointer text-left decoration-accent decoration-1 underline-offset-4 hover:text-accent hover:underline ${className}`}>
      {children}
    </button>
  );
}

function Entry({ found, onPick }: { found: Found; onPick: (word: string) => void }) {
  const [shown, setShown] = useState(20);
  const everyone = found.two.length;
  useEffect(() => setShown(20), [found.text]);
  return (
    <div className="mt-8 grid gap-12 lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-x-16">
      <section>
        <Label>{found.same.length > 0 ? `${many(found.same.length, 'entry', 'entries')} with the same letters` : 'The same letters'}</Label>
        {found.same.length === 0 && <p className="mt-2 text-base text-ink-soft">No other word or phrase in the lists has exactly these letters.</p>}
        <ul className="mt-2 space-y-2">
          {found.same.map((s) => (
            <li key={s.entry}>
              <Word onPick={onPick} className={`font-display text-2xl ${s.checked || s.entry.includes(' ') ? 'text-ink' : 'text-ink-faint'}`}>{s.entry}</Word>
              {s.name && <span className="ml-2 text-sm text-ink-faint">a name</span>}
              {s.kin && (
                <span className="block text-sm text-accent">
                  {s.kin.form === 'spelling' ? 'The same word, spelled another way: ' : s.kin.relation === 'same-sense' ? 'They mean the same: ' : 'One defines the other: '}
                  <span className="text-ink-soft">{s.kin.gloss}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="lg:row-span-2">
        <Label>{everyone > 0 ? `${many(everyone, 'two-word anagram')}, best first` : 'Two words'}</Label>
        {everyone === 0 && <p className="mt-2 text-base text-ink-soft">No two of the words use exactly these letters.</p>}
        <ol className="mt-2 space-y-1.5">
          {found.two.slice(0, shown).map((t) => (
            <li key={`${t.first} ${t.second}`} className="font-display text-2xl text-ink">
              <Word onPick={onPick} className={t.clue === t.first ? 'text-accent' : ''}>{t.first}</Word> <Word onPick={onPick} className={t.clue === t.second ? 'text-accent' : ''}>{t.second}</Word>
            </li>
          ))}
        </ol>
        {found.two.some((t) => t.clue) && <p className="mt-3 text-sm text-ink-soft">A word in red is one that WordNet uses to define “{found.text}”, or the other way around.</p>}
        <div className="mt-5 grid grid-cols-2 gap-2 sm:flex">
          {everyone > shown && <Press onClick={() => setShown(shown + 100)}>Show {Math.min(100, everyone - shown)} more</Press>}
          <a href={`/#q=${encodeURIComponent(found.text)}`} className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-rule bg-surface px-4 py-2 text-sm whitespace-nowrap text-ink-soft transition-colors duration-150 hover:border-rule-strong hover:text-ink">
            Any number of words
          </a>
        </div>
      </section>
      <section className="space-y-8">
        <StepList label="One letter more" steps={found.more} sign="+" onPick={onPick} />
        <StepList label="One letter less" steps={found.less} sign="−" onPick={onPick} />
      </section>
    </div>
  );
}

function StepList({ label, steps, sign, onPick }: { label: string; steps: readonly Steps[]; sign: string; onPick: (word: string) => void }) {
  if (steps.length === 0) return null;
  return (
    <div>
      <Label>{label}</Label>
      <dl className="mt-2 space-y-1">
        {steps.map(({ letter, words }) => (
          <div key={letter} className="flex gap-4">
            <dt className="font-display w-7 shrink-0 text-lg text-accent">{sign}{letter}</dt>
            <dd className="font-display flex flex-wrap gap-x-4 text-lg text-ink">{words.map((w) => <Word key={w} onPick={onPick}>{w}</Word>)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Questions({ chosen, onChoose, onPick, onOpen }: { chosen: string; onChoose: (id: string) => void; onPick: (word: string) => void; onOpen: (spec: Spec) => void }) {
  const asked = QUESTIONS.find((q) => q.id === chosen);
  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[22rem_1fr] lg:gap-16">
      <ul className="divide-y divide-rule border-y border-rule self-start">
        {QUESTIONS.map((q) => (
          <li key={q.id}>
            <button type="button" aria-pressed={q.id === chosen} onClick={() => { onChoose(q.id); if (innerWidth < 1024) setTimeout(() => document.getElementById('answer')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); }} className={`font-display min-h-12 w-full py-2.5 text-left text-lg/snug transition-colors duration-150 hover:text-accent ${q.id === chosen ? 'text-accent' : 'text-ink'}`}>
              {q.text}
            </button>
          </li>
        ))}
      </ul>
      <div id="answer" className="min-h-80 scroll-mt-6">{asked ? <Answer key={asked.id} asked={asked} onPick={onPick} onOpen={onOpen} /> : <p className="text-base text-ink-faint">Choose a question.</p>}</div>
    </div>
  );
}

function Answer({ asked, onPick, onOpen }: { asked: Asked; onPick: (word: string) => void; onOpen: (spec: Spec) => void }) {
  const list = useAsk('spec' in asked ? { k: 'compose', spec: asked.spec, most: 300 } : { k: 'ask', question: asked.question });
  return (
    <section aria-live="polite">
      <h2 className="font-display text-2xl text-ink">{asked.text}</h2>
      <p className="mt-2 max-w-prose text-base text-ink-soft">{asked.note}</p>
      <Rows state={list} table={'spec' in asked ? asked.spec.table : asked.question} onPick={onPick} />
      {'spec' in asked && list.answer && (
        <div className="mt-6">
          <Press onClick={() => onOpen(asked.spec)}>Change this list</Press>
        </div>
      )}
    </section>
  );
}

function Rows({ state, table, onPick }: { state: ReturnType<typeof useAsk<'compose'>>; table: Table | 'kin' | 'phrases' | 'ladders'; onPick: (word: string) => void }) {
  const [shown, setShown] = useState(40);
  const list = state.answer;
  if (state.failed) return <p className="mt-6 text-base text-accent">That did not work. Reload the page and try again.</p>;
  if (!list) return <p className="mt-6 text-base text-ink-faint tabular-nums">{state.part > 0 ? `Reading the atlas… ${Math.round(state.part * 100)}%` : 'Opening the atlas…'}</p>;
  const rows = list.rows.slice(0, shown);
  const words = (text: string, className = '') => text.split(' ').map((w, i) => <span key={`${w}${i}`}>{i > 0 && ' '}<Word onPick={onPick} className={className}>{w}</Word></span>);
  return (
    <div className={`mt-6 transition-opacity duration-150 ${state.busy ? 'opacity-50' : ''}`}>
      <p className="text-sm text-ink-soft tabular-nums">{list.n === 0 ? 'Nothing fits all of that.' : `${many(list.n, 'row')}${list.n > rows.length ? `, the first ${figures(rows.length)} here` : ''}`}</p>
      <ol className="mt-3 divide-y divide-rule">
        {rows.map((row, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-4 py-2">
            {table === 'two' ? (
              <>
                <Word onPick={onPick} className="text-base text-ink-soft">{row[0]!}</Word>
                <span className="font-display text-xl text-ink">
                  <Word onPick={onPick} className={row[4] === row[1] ? 'text-accent' : ''}>{row[1]!}</Word> <Word onPick={onPick} className={row[4] === row[2] ? 'text-accent' : ''}>{row[2]!}</Word>
                </span>
              </>
            ) : table === 'more' ? (
              <>
                <span className="text-base text-ink-soft"><Word onPick={onPick}>{row[0]!}</Word> <span className="text-accent">+ {row[1]}</span></span>
                <Word onPick={onPick} className="font-display text-xl text-ink">{row[2]!}</Word>
              </>
            ) : table === 'words' ? (
              <>
                <Word onPick={onPick} className="font-display text-xl break-words text-ink">{row[0]!}</Word>
                <span className="text-sm text-ink-soft tabular-nums">{row[2] === '0' && row[3] === '0' ? `${row[1]} letters` : `${many(Number(row[3]), 'phrase')}, ${many(Number(row[2]), 'word')}`}</span>
              </>
            ) : table === 'kin' ? (
              <>
                <span className="font-display text-xl text-ink"><Word onPick={onPick}>{row[0]!}</Word> <Word onPick={onPick} className="block sm:inline">{row[1]!}</Word></span>
                <span className="text-sm text-ink-soft">{row[2]}</span>
              </>
            ) : table === 'ladders' ? (
              <>
                <Word onPick={onPick} className="font-display text-xl text-ink">{row[0]!}</Word>
                <span className="text-sm/relaxed text-ink-soft">{row[2]}</span>
              </>
            ) : table === 'phrases' ? (
              <>
                <Word onPick={onPick} className="font-display text-xl/snug text-ink">{row[0]!}</Word>
                <Word onPick={onPick} className="font-display text-xl/snug text-ink">{row[1]!}</Word>
              </>
            ) : (
              <>
                <Word onPick={onPick} className="font-display text-xl break-words text-ink">{row[0]!}</Word>
                <span className="font-display text-xl break-words text-ink-soft">{words(row[1]!)}</span>
              </>
            )}
          </li>
        ))}
      </ol>
      {list.rows.length > shown && (
        <div className="mt-4">
          <Press onClick={() => setShown(shown + 100)}>Show more</Press>
        </div>
      )}
    </div>
  );
}

const FIELD = 'min-h-11 w-full rounded-[10px] border border-rule bg-surface px-3 text-base text-ink outline-none transition-colors duration-150 placeholder:text-ink-faint focus:border-accent';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-semibold text-ink-soft">{label}</span>
      {children}
    </label>
  );
}

const ORDERS: Record<Table, readonly (readonly [Order, string])[]> = {
  two: [['best', 'Reads best first']],
  one: [['most', 'Most anagrams first'], ['longest', 'Longest first'], ['a-z', 'A to Z']],
  more: [['a-z', 'A to Z'], ['longest', 'Longest first']],
  words: [['most', 'Most phrases first'], ['longest', 'Longest first'], ['a-z', 'A to Z']],
};
/** The most rows a file from this page holds. The dataset has them all. */
const MOST = 200_000;

function Composer({ spec, onChange, onPick }: { spec: Spec; onChange: (change: Partial<Spec>) => void; onPick: (word: string) => void }) {
  const list = useAsk({ k: 'compose', spec, most: 300 }, 200);
  const [saving, setSaving] = useState(false);
  const { copied, copy } = useCopy();
  const text = (key: 'has' | 'starts' | 'ends' | 'using', placeholder: string) => (
    <input value={spec[key]} onChange={(e) => onChange({ [key]: e.target.value.toLowerCase().replace(/[^a-z]/g, '') })} placeholder={placeholder} autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false} className={FIELD} />
  );
  const number = (key: 'min' | 'max') => (
    <select value={spec[key]} onChange={(e) => { const n = Number(e.target.value); onChange(key === 'min' ? { min: n, max: Math.max(n, spec.max) } : { max: n, min: Math.min(n, spec.min) }); }} className={FIELD}>
      {[...Array.from({ length: 24 }, (_, i) => i + 1), 60].map((n) => <option key={n} value={n}>{n === 60 ? 'Any' : n}</option>)}
    </select>
  );
  const tick = (key: 'common' | 'uncut' | 'clue' | 'alone', name: string) => (
    <label className="flex min-h-11 items-center gap-3 text-base text-ink">
      <input type="checkbox" checked={spec[key]} onChange={(e) => onChange({ [key]: e.target.checked })} className="size-5 shrink-0 accent-accent" />
      {name}
    </label>
  );
  const save = async () => {
    setSaving(true);
    try {
      const full: List = await ask({ k: 'compose', spec, most: MOST });
      await handOver(new Blob([csv(full.columns, full.rows)], { type: 'text/csv' }), `ars-magna-${spec.table}.csv`);
    } finally {
      setSaving(false);
    }
  };
  const n = list.answer?.n ?? 0;
  const orders = ORDERS[spec.table];
  const order = orders.some(([o]) => o === spec.order) ? spec.order : orders[0]![0];
  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[22rem_1fr] lg:gap-16">
      <div className="space-y-5 self-start">
        <Field label="A list of">
          <select value={spec.table} onChange={(e) => { const table = e.target.value as Table; onChange({ table, order: ORDERS[table][0]![0], using: '', clue: false, alone: false }); }} className={FIELD}>
            {TABLES.map(({ table, name }) => <option key={table} value={table}>{{ two: 'Two-word anagrams', one: 'One-word anagrams', more: 'Words with a letter added', words: 'Words' }[table] ?? name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Letters, from">{number('min')}</Field>
          <Field label="To">{number('max')}</Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts with">{text('starts', 're')}</Field>
          <Field label="Ends with">{text('ends', 'tion')}</Field>
        </div>
        <div className={spec.table === 'two' ? 'grid grid-cols-2 gap-3' : ''}>
          <Field label="Has the letters">{text('has', 'zz')}</Field>
          {spec.table === 'two' && <Field label="Turns into">{text('using', 'room')}</Field>}
        </div>
        <div>
          {tick('common', 'Everyday words only')}
          {spec.table === 'two' && tick('uncut', 'Leave out words just cut in two')}
          {spec.table === 'two' && tick('clue', 'Only where the definition agrees')}
          {spec.table === 'more' && tick('uncut', 'Only where the letters move')}
          {spec.table === 'words' && tick('alone', 'Only words with no anagram')}
        </div>
        {orders.length > 1 && (
          <Field label="In order">
            <select value={order} onChange={(e) => onChange({ order: e.target.value as Order })} className={FIELD}>
              {orders.map(([o, name]) => <option key={o} value={o}>{name}</option>)}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Press main disabled={n === 0 || saving} onClick={() => void save()}>{saving ? 'Writing…' : 'Save as CSV'}</Press>
          <Press onClick={() => void copy('link', location.href)}>{copied === 'link' ? 'Copied' : 'Copy link'}</Press>
        </div>
        {n > MOST && <p className="text-sm text-ink-soft">The file holds the first {figures(MOST)}.{ATLAS_DATASET.published && ' The dataset has all of them.'}</p>}
      </div>
      <div className="min-w-0">
        <Rows state={list} table={spec.table} onPick={onPick} />
        <details className="mt-8">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm text-ink-soft hover:text-ink">The same list from the dataset, in SQL</summary>
          {!ATLAS_DATASET.published && <p className="text-sm text-ink-soft">It will run in DuckDB once the dataset is published.</p>}
          <pre className="mt-2 overflow-x-auto rounded-[10px] border border-rule bg-surface p-4 text-[13px]/relaxed text-ink">{sql({ ...spec, order })}</pre>
          <div className="mt-2">
            <Press onClick={() => void copy('sql', sql({ ...spec, order }))}>{copied === 'sql' ? 'Copied' : 'Copy the SQL'}</Press>
          </div>
        </details>
      </div>
    </div>
  );
}

/** What a step takes out and puts in. */
function change(from: string, to: string): { out: string; in: string } {
  const left = [...to];
  const gone = [...from].filter((c) => {
    const i = left.indexOf(c);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
  return { out: gone.join(''), in: left.join('') };
}

function Way({ from, to, onChange, onPick }: { from: string; to: string; onChange: (change: { from?: string; to?: string }, typed: boolean) => void; onPick: (word: string) => void }) {
  const clean = (text: string) => text.toLowerCase().trim();
  const ready = clean(from) && clean(to);
  const way = useAsk(ready ? { k: 'connect', from: clean(from), to: clean(to) } : null, 200);
  const chain = way.answer;
  return (
    <div className="mt-8">
      <p className="max-w-prose text-base text-ink-soft">The shortest way from one word to another. At each step the letters are shuffled, and one is added, dropped, or traded. Every step is a word.</p>
      <div className="mt-6 grid gap-6 sm:grid-cols-2 sm:gap-10">
        <TextLine label="From" value={from} onChange={(value) => onChange({ from: value }, true)} />
        <TextLine label="To" value={to} onChange={(value) => onChange({ to: value }, true)} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {WAYS.map(([a, b]) => (
          <button key={a} type="button" aria-pressed={a === from && b === to} onClick={() => onChange({ from: a, to: b }, false)} className={`font-display min-h-11 rounded-[10px] border px-3 py-1.5 text-base transition-colors duration-150 ${a === from && b === to ? 'border-accent bg-accent-wash text-accent' : 'border-rule bg-surface text-ink-soft hover:border-rule-strong hover:text-ink'}`}>
            {a} to {b}
          </button>
        ))}
      </div>
      <div aria-live="polite" className={`mt-10 min-h-60 transition-opacity duration-150 ${way.busy ? 'opacity-50' : ''}`}>
        {!chain && way.busy && <p className="text-base text-ink-faint">Looking for a way…</p>}
        {way.failed && <p className="text-base text-accent">That did not work. Reload the page and try again.</p>}
        {chain && 'lost' in chain && <p className="text-base text-ink-soft">“{chain.lost}” is not one of the atlas’s words.</p>}
        {chain && 'words' in chain && chain.words.length === 0 && <p className="text-base text-ink-soft">There is no way between them.</p>}
        {chain && 'words' in chain && chain.words.length > 0 && (
          <>
            <Label>{many(chain.words.length - 1, 'step')}{chain.everyday ? ', in everyday words' : ', with some rare words'}</Label>
            <ol className="mt-3">
              {chain.words.map((word, i) => {
                const step = i > 0 ? change(chain.words[i - 1]!, word) : null;
                return (
                  <li key={`${word}${i}`} className="grid grid-cols-[4.5rem_1fr] items-baseline gap-4 border-b border-rule py-2">
                    <span className="text-sm text-ink-soft tabular-nums">
                      {step && (step.out || step.in ? <>{step.out && <span>−{step.out} </span>}{step.in && <span className="text-accent">+{step.in}</span>}</> : 'shuffle')}
                    </span>
                    <Word onPick={onPick} className="font-display text-3xl text-ink">{word}</Word>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

function About() {
  return (
    <section className="mt-20 max-w-prose space-y-3 text-sm text-ink-soft">
      <h2 className="font-display text-2xl text-ink">What is in it</h2>
      <p>
        A list of all anagrams has no end, so this one says what it covers. Its words are single words of the letters a to z that at least two of six open word lists have and this
        site knows. Between those, no one-word or two-word anagram is left out, and neither is any step of one letter. The names and phrases with the same letters come from every entry of the six
        lists, 1,179,657 of them.
      </p>
      <p>
        The rows say that letters match, and most two-word anagrams mean nothing. “Everyday words” and the order they come in are there to find the ones that do. A word being here does not make
        it kind: nothing was taken out for being rude.
      </p>
      <p>
        The whole of it, 45 MB, is a dataset under CC BY-SA 4.0
        {ATLAS_DATASET.published ? (
          <>
            {', '}
            <a href={ATLAS_DATASET.href} target="_blank" rel="noopener noreferrer" className="text-ink underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent">
              on Hugging Face
            </a>
            .
          </>
        ) : (
          <>
            , to be published as <span className="text-ink">{ATLAS_DATASET.name}</span> on Hugging Face.
          </>
        )}{' '}
        Everything on this page happens in your browser.
      </p>
    </section>
  );
}
