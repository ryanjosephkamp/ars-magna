import { useEffect, useState, type ReactNode } from 'react';
import { TIERS, totalKind, UNLIMITED_WORDS, type Query, type Tier } from '@ars-magna/engine';

import { TIER_LABEL } from '../lib/analysis.ts';
import { foldText } from '../lib/ledger.ts';
import { byWords, share, short, without } from '../lib/figures.ts';
import { reading } from '../rooms/every/sheet.ts';
import { orders } from '../rooms/engine/race.ts';
import { useClient } from '../rooms/useClient.ts';

/** No count here goes past this many words; a text whose anagrams have more has its last bar say so. */
const MOST = 14;
const ALPHABET = [...'abcdefghijklmnopqrstuvwxyz'];
const figures = (n: bigint) => n.toLocaleString('en-US');

type Found = { readonly key: string; readonly tiers: Partial<Record<Tier, string>>; readonly atMost: readonly bigint[]; readonly more: Record<string, string>; readonly less: Record<string, string>; readonly done: boolean };
const nothing = (key: string): Found => ({ key, tiers: {}, atMost: [], more: {}, less: {}, done: false });

function Part({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="pt-9">
      <h2 className="font-display text-2xl">{title}</h2>
      {note && <p className="mt-1 text-[15px] text-ink-soft">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Bar({ name, n, most, whole, on, onPress }: { name: string; n: bigint; most: bigint; whole: bigint | null; on?: boolean; onPress?: () => void }) {
  const row = (
    <>
      <span className={`text-[15px] ${on ? 'font-bold text-ink' : 'text-ink-soft'}`}>{name}</span>
      <span className="block h-6 rounded-r-[4px] bg-blue transition-[width] duration-500 ease-out-quart" style={{ width: `${n === 0n ? 0 : Math.max(0.5, Number((n * 1000n) / most) / 10)}%` }} />
      <span className="text-right text-[15px] text-ink">
        {figures(n)}
        {whole !== null && whole > 0n && <span className="block text-[13px] text-ink-faint">{share(n, whole)}</span>}
      </span>
    </>
  );
  const look = 'grid min-h-11 w-full grid-cols-[5.4rem_minmax(0,1fr)_minmax(5.5rem,auto)] items-center gap-3 text-left';
  return onPress ? <button type="button" onClick={onPress} aria-pressed={on ?? false} className={`${look} rounded-[8px] transition-colors duration-150 hover:bg-sunken`}>{row}</button> : <div className={look}>{row}</div>;
}

function Letter({ letter, total, most, onPress, says }: { letter: string; total: string | undefined; most: number; onPress(): void; says: string }) {
  const n = total !== undefined && totalKind(total) === 'exact' ? BigInt(total) : null;
  const depth = n === null || n === 0n ? 0 : Math.max(0.04, Number(n) / most);
  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={`${says} ${letter}: ${n === null ? 'counting' : `${figures(n)} anagrams`}`}
      className={`grid h-[3.35rem] content-center justify-items-center rounded-[8px] transition-[filter] duration-150 hover:brightness-95 ${depth > 0.7 ? 'text-white' : 'text-ink'}`}
      style={{ background: depth === 0 ? 'var(--color-sunken)' : `color-mix(in oklch, var(--color-blue) ${Math.round(depth * 100)}%, oklch(0.94 0.025 266))` }}
    >
      <span className="text-[17px] leading-none font-bold">{letter}</span>
      <span className="mt-1 text-[12.5px] leading-none">{total === undefined ? '…' : n === null ? 'many' : short(n)}</span>
    </button>
  );
}

/** The numbers behind a search: how many anagrams by words, by dictionary, and with one letter more or less. */
export function FiguresView({ query, total, onTier, onText }: { query: Query; total: string; onTier(tier: Tier): void; onText(text: string): void }) {
  const { client, failed } = useClient();
  const key = JSON.stringify(query);
  const [found, setFound] = useState<Found>(() => nothing(key));
  const letters = foldText(query.input).letters;
  const exact = totalKind(total) === 'exact';

  useEffect(() => {
    if (!client) return;
    let live = true;
    let now = nothing(key);
    const put = (next: Partial<Found>) => {
      now = { ...now, ...next };
      if (live) setFound(now);
    };
    put({});
    void (async () => {
      const count = async (q: Query) => (live ? ((await client.count(q).catch(() => null))?.total ?? null) : null);
      for (const tier of TIERS) {
        const n = tier === query.tier ? total : await count({ ...query, tier });
        if (n !== null) put({ tiers: { ...now.tiers, [tier]: n } });
      }
      if (exact) {
        const last = Math.min(MOST, query.maxWords === UNLIMITED_WORDS ? MOST : query.maxWords);
        for (let k = 1; k <= last && live; k++) {
          const n = await count({ ...query, maxWords: k });
          if (n === null || totalKind(n) !== 'exact') break;
          put({ atMost: [...now.atMost, BigInt(n)] });
          if (n === total) break;
        }
        for (const c of ALPHABET) {
          const n = await count({ ...query, input: `${query.input} ${c}` });
          if (n !== null) put({ more: { ...now.more, [c]: n } });
        }
        for (const c of new Set([...letters].sort())) {
          const n = await count({ ...query, input: without(query.input, c) });
          if (n !== null) put({ less: { ...now.less, [c]: n } });
        }
      }
      put({ done: true });
    })();
    return () => { live = false; };
  }, [client, key, total]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <p className="py-8 text-sm text-ink-soft">The dictionary didn’t load. Reload to try again.</p>;
  const whole = exact ? BigInt(total) : null;
  const byLength = byWords(found.atMost);
  const first = byLength.findIndex((r) => r.count > 0n);
  const peak = byLength.reduce((m, r) => (r.count > m ? r.count : m), 1n);
  const rest = whole !== null && found.done && found.atMost.length > 0 ? whole - found.atMost.at(-1)! : 0n;
  const tiers = TIERS.flatMap((t) => { const n = found.tiers[t]; return n !== undefined && totalKind(n) === 'exact' ? [{ t, n: BigInt(n) }] : []; });
  const top = (all: Record<string, string>) => Math.max(1, ...Object.values(all).map((n) => (totalKind(n) === 'exact' ? Number(n) : 1)));
  const kinds = new Set(letters).size;
  const plain = /^[a-z]+$/.test(letters);
  const link = new URLSearchParams({ t: query.input.trim() });
  return (
    <div>
      <dl className="divide-y divide-rule border-b border-rule pt-3 text-[15px]">
        {[
          ['Letters', `${letters.length}, of ${kinds} ${kinds === 1 ? 'kind' : 'kinds'}`],
          ...(plain ? [['Orders they can go in', figures(orders(letters))]] : []),
          ...(whole !== null && whole > 0n ? [['Reading one a second', reading(whole)]] : []),
        ].map(([a, b]) => (
          <div key={a} className="flex flex-wrap items-baseline justify-between gap-x-6 py-2.5">
            <dt className="text-ink-soft">{a}</dt>
            <dd className="font-semibold break-all text-ink">{b}</dd>
          </div>
        ))}
      </dl>

      {!exact && <p className="pt-6 text-[15px] text-ink-soft">This text has too many anagrams to count one by one, so there’s no exact breakdown. Up to about 40 letters, there is.</p>}

      {exact && (
        <Part title="By number of words">
          {byLength.length === 0 && <p className="text-sm text-ink-faint">Counting…</p>}
          {byLength.slice(Math.max(0, first)).map((r) => <Bar key={r.words} name={`${r.words} ${r.words === 1 ? 'word' : 'words'}`} n={r.count} most={peak} whole={whole} />)}
          {rest > 0n && <Bar name={`${found.atMost.length + 1} or more`} n={rest} most={rest > peak ? rest : peak} whole={whole} />}
        </Part>
      )}

      {tiers.length > 0 && (
        <Part title="In each dictionary" note="Press one to search with it.">
          {tiers.map(({ t, n }) => <Bar key={t} name={TIER_LABEL[t]} n={n} most={tiers.reduce((m, x) => (x.n > m ? x.n : m), 1n)} whole={null} on={t === query.tier} onPress={() => onTier(t)} />)}
        </Part>
      )}

      {exact && (
        <Part title="With one letter more" note="How many anagrams there would be. Press a letter to add it.">
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-9">
            {ALPHABET.map((c) => <Letter key={c} letter={c} says="Add" total={found.more[c]} most={top(found.more)} onPress={() => onText(`${query.input.trimEnd()} ${c}`)} />)}
          </div>
        </Part>
      )}
      {exact && letters.length > 1 && (
        <Part title="With one letter less" note="Press a letter to take it away.">
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-9">
            {[...new Set([...letters].sort())].map((c) => <Letter key={c} letter={c} says="Take away" total={found.less[c]} most={top(found.less)} onPress={() => onText(without(query.input, c))} />)}
          </div>
        </Part>
      )}

      <Part title="See it">
        <div className="grid gap-3 sm:grid-cols-2">
          <a href={`/every#${link}`} className="block rounded-[14px] bg-lilac p-5 text-ink transition-[filter] duration-150 hover:brightness-95">
            <span className="font-display block text-2xl font-bold">Every one</span>
            <span className="mt-1 block text-[15px]">All of them on one sheet, each on its own slip of paper.</span>
          </a>
          <a href={`/engine#${link}`} className="block rounded-[14px] bg-yellow p-5 text-ink transition-[filter] duration-150 hover:brightness-95">
            <span className="font-display block text-2xl font-bold">The engine</span>
            <span className="mt-1 block text-[15px]">How they’re counted without writing one down, on this text.</span>
          </a>
        </div>
      </Part>
    </div>
  );
}
