import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { buildHref, searchHref } from '../../lib/urlState.ts';
import { reading } from '../every/sheet.ts';
import { Press, Room, TextLine } from '../Room.tsx';
import { drawLadder, drawTable, Field, ladderHeight, pen } from './draw.ts';
import { FITS, MANY, RARER, type Best, type Rung, type Said } from './protocol.ts';
import { orders } from './race.ts';
import type { Heard, Run } from './race.worker.ts';
import { boxes, layout, Table } from './table.ts';
import { useEngine, type Ask } from './useEngine.ts';

const FIRST = 'dormitory';
const TRY = ['dormitory', 'the morse code', 'the meaning of life', 'it was the best of times'];
/** The most boxes the page draws. */
const DRAWN = 40000;

const plain = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trimStart().slice(0, 90);
const lettersOf = (s: string) => s.replace(/[^a-z]/g, '');
const commas = (n: number | bigint | string) => BigInt(typeof n === 'number' ? Math.round(n) : n).toLocaleString('en-US');
const readHash = () => new URLSearchParams(location.hash.slice(1)).get('t') ?? '';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const spent = (ms: number) => (ms < 10 ? `${ms.toFixed(1)} ms` : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} seconds` : reading(BigInt(Math.round(ms / 1000))));

/** Calls back once, when the thing it is given to first comes into view. */
function useSeen<T extends HTMLElement>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current || seen) return;
    const watch = new IntersectionObserver((all) => all.some((e) => e.isIntersecting) && setSeen(true), { threshold: 0.35 });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [seen]);
  return [ref, seen];
}
/** How wide something is on the page, kept up to date. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const watch = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}

function Band({ title, children, demo, className }: { title: string; children: ReactNode; demo: ReactNode; className: string }) {
  return (
    <section className={className}>
      <div className="mx-auto grid max-w-6xl gap-x-14 gap-y-8 px-6 py-14 sm:py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-4 text-[17px]/[1.5] lg:sticky lg:top-10 lg:self-start">
          <h2 className="font-display text-[clamp(2.2rem,8.6vw,3.6rem)] leading-[0.96] text-balance">{title}</h2>
          {children}
        </div>
        <div className="min-w-0">{demo}</div>
      </div>
    </section>
  );
}

/* ---------- letters, not order ---------- */

function Tiles({ text, sorted, width }: { text: string; sorted: boolean; width: number }) {
  const letters = lettersOf(text);
  const per = Math.max(1, Math.min(letters.length, Math.max(9, Math.floor(width / 34))));
  const size = Math.min(58, width / per);
  const lines = Math.ceil(letters.length / per);
  const home = useMemo(() => {
    const at: number[] = [];
    [...letters].map((c, i) => [c, i] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1])).forEach(([, i], k) => { at[i] = k; });
    return at;
  }, [letters]);
  return (
    <div className="relative" style={{ height: lines * size }} role="img" aria-label={sorted ? [...letters].sort().join(' ') : text}>
      {[...letters].map((c, i) => {
        const k = sorted ? home[i]! : i;
        return (
          <span
            key={i}
            className="absolute top-0 left-0 grid place-items-center p-[1.5px] transition-transform duration-700 ease-out-quart"
            style={{ width: size, height: size, transform: `translate(${(k % per) * size}px, ${Math.floor(k / per) * size}px)`, transitionDelay: `${sorted ? home[i]! * 18 : i * 18}ms` }}
          >
            <span className="grid size-full place-items-center rounded-[5px] bg-ink font-bold text-white" style={{ fontSize: size * 0.56 }}>
              {c}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function Letters({ text, other }: { text: string; other: string | null }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [look, seen] = useSeen<HTMLDivElement>();
  const [sorted, setSorted] = useState(false);
  useEffect(() => {
    if (!seen) return;
    const wait = setTimeout(() => setSorted(true), 900);
    return () => clearTimeout(wait);
  }, [seen]);
  return (
    <div ref={box}>
      <div ref={look} className="space-y-5">
        {width > 0 && [text, other].map((t, i) => t && (
          <div key={i}>
            <p className="mb-1.5 text-[15px] font-semibold">{t}</p>
            <Tiles text={t} sorted={sorted} width={width} />
          </div>
        ))}
        <Press onClick={() => setSorted(!sorted)}>{sorted ? 'Put them back' : 'Sort the letters'}</Press>
      </div>
    </div>
  );
}

/* ---------- the words that fit ---------- */

const INK = (r: number, g: number, b: number) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
const [STILL, GONE, GOING, KEPT] = [INK(236, 231, 220), INK(62, 63, 78), INK(240, 85, 43), INK(252, 203, 47)];

function Dictionary({ said, ask }: { said: Said; ask: Ask }) {
  const [look, seen] = useSeen<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<Field | null>(null);
  const [step, setStep] = useState(-1);
  const [again, setAgain] = useState(0);
  const [asked, setAsked] = useState<{ word: string; why: number } | null>(null);
  // The reasons that put any word out, in the order they are gone through.
  const reasons = useMemo(() => said.out.flatMap((n, r) => (r < FITS && n > 0 ? [r] : [])), [said]);
  const total = said.why.length;

  useEffect(() => { setAsked(null); setStep(-1); }, [said]);
  useEffect(() => {
    if (!seen) return;
    if (calm()) { setStep(reasons.length); return; }
    let k = -1;
    setStep(-1);
    const go = setInterval(() => {
      setStep(++k);
      if (k >= reasons.length) clearInterval(go);
    }, 190);
    return () => clearInterval(go);
  }, [seen, reasons, again]);
  useEffect(() => {
    if (!canvas.current || !seen) return;
    if (!field.current || field.current.many !== total) field.current = new Field(canvas.current, total);
    const now = reasons[step] ?? -1;
    const out = new Set(reasons.slice(0, Math.max(0, step)));
    const over = step >= reasons.length;
    const ink = Uint32Array.from({ length: 29 }, (_, r) => (r === now ? GOING : out.has(r) ? GONE : over && r === FITS ? KEPT : STILL));
    field.current.draw((i) => ink[said.why[i]!]!);
    if (over && said.words.length < 3000) {
      const fits: number[] = [];
      for (let i = 0; i < total; i++) if (said.why[i] === FITS) fits.push(i);
      field.current.ring(fits, '#fccb2f');
    }
  }, [step, said, seen, reasons, total]);

  const reasonOf = (r: number) => (r < 26 ? `has ${'aefhilmnorsx'.includes(String.fromCharCode(97 + r)) ? 'an' : 'a'} ${String.fromCharCode(97 + r)}, and the text has none` : r === MANY ? 'needs more of a letter than the text has' : r === RARER ? 'is only in the larger dictionaries' : 'fits');
  const left = total - reasons.slice(0, Math.max(0, step + 1)).reduce((s, r) => s + said.out[r]!, 0);
  const now = reasons[step];
  return (
    <div ref={look} className="space-y-4">
      <p className="text-[clamp(1.9rem,8.4vw,3.4rem)] leading-none font-[760] tracking-[-0.045em]">
        {commas(left)} <span className="text-[0.5em] tracking-[-0.02em] opacity-80">{step >= reasons.length ? (left === 1 ? 'word fits' : 'words fit') : 'words left'}</span>
      </p>
      <p className="min-h-6 text-[15px] text-white/80" aria-live="polite">
        {asked ? <><b className="text-white">{asked.word}</b> {reasonOf(asked.why)}</> : now === undefined ? 'One dot for each word, A to Z. Press one to see why it’s in or out.' : now < 26 ? `Out: words with ${String.fromCharCode(97 + now)}` : now === MANY ? 'Out: words that use a letter too many times' : 'Out: words only the larger dictionaries have'}
      </p>
      <canvas
        ref={canvas}
        className="aspect-[1/1.05] w-full cursor-crosshair sm:aspect-[4/3]"
        role="img"
        aria-label={`${commas(total)} dots, one for each word; ${commas(said.out[FITS]!)} of them fit`}
        onClick={(e) => {
          if (!field.current) return;
          const r = e.currentTarget.getBoundingClientRect();
          let at = field.current.at((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
          // A finger covers many dots, so a word that fits is taken if one is near.
          if (step >= reasons.length) {
            const near = Math.ceil((9 * (window.devicePixelRatio || 1)) / field.current.pitch);
            let best = near * near;
            const [col, row] = [at % field.current.cols, Math.floor(at / field.current.cols)];
            for (let y = -near; y <= near; y++) for (let x = -near; x <= near; x++) {
              const i = (row + y) * field.current.cols + col + x;
              if (said.why[i] === FITS && x * x + y * y < best) { best = x * x + y * y; at = i; }
            }
          }
          void ask<'word'>({ k: 'word', at }).then((a) => setAsked({ word: a.word, why: said.why[at]! }), () => {});
        }}
      />
      <Press onClick={() => { setAsked(null); setAgain(again + 1); }} className="!border-white/25 !bg-transparent !text-white hover:!border-white">Go through them again</Press>
    </div>
  );
}

/* ---------- the table ---------- */

/** As much of the text as the page can draw a table for: whole words from its start, or letters of its first word. */
function drawable(text: string): string {
  if (boxes(lettersOf(text)) <= DRAWN) return text;
  const words = text.trim().split(' ');
  while (words.length > 1 && boxes(lettersOf(words.join(' '))) > DRAWN) words.pop();
  let some = words.join(' ');
  while (boxes(lettersOf(some)) > DRAWN) some = some.slice(0, -1);
  return some;
}

function Counting({ text, said }: { text: string; said: Said }) {
  const shown = useMemo(() => drawable(text.trim()), [text]);
  const whole = shown === text.trim();
  const letters = lettersOf(shown);
  const table = useMemo(() => {
    const has = (w: string) => [...new Set(w)].every((c) => w.split(c).length <= letters.split(c).length);
    return new Table(letters, whole ? said.words : said.words.filter(has));
  }, [letters, said, whole]);
  const [frame, width] = useWidth<HTMLDivElement>();
  const plan = useMemo(() => layout(table, width > 560 ? 1.5 : 0.9), [table, width]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lit = useRef<Set<number>>(new Set());
  const [done, setDone] = useState(0);
  const [going, setGoing] = useState(false);
  const [box, setBox] = useState<number | null>(null);
  const height = width > 0 ? Math.min((width * plan.rows) / plan.cols, width * 1.25) : 0;

  const draw = useCallback(() => {
    if (canvas.current && width > 0) drawTable(pen(canvas.current, height), table, plan, lit.current, box);
  }, [table, plan, width, height, box]);
  useLayoutEffect(draw, [draw, done]);
  const to = useCallback((n: number) => {
    lit.current = new Set();
    while (table.done > n) table.back();
    while (table.done < n) { const changed = table.next(); if (n - table.done < 1) lit.current = new Set(changed); }
    if (table.done === table.words.length) lit.current = new Set();
    setDone(table.done);
  }, [table]);
  useEffect(() => { setDone(table.done); setBox(null); setGoing(false); }, [table]);

  useEffect(() => {
    if (!going) return;
    const all = table.words.length;
    const ms = 9000;
    // Slowly enough at first to follow each word, and then faster and faster.
    const start = performance.now() - ms * Math.cbrt(table.done / all);
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / ms);
      const n = Math.floor(all * t ** 3);
      if (n > table.done) to(n);
      if (t < 1) frame = requestAnimationFrame(tick);
      else setGoing(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [going, table, to]);
  const [look, seen] = useSeen<HTMLDivElement>();
  useEffect(() => {
    if (!seen || table.words.length === 0) return;
    if (calm()) to(table.words.length);
    else setGoing(true);
  }, [seen, table, to]);

  const over = done === table.words.length;
  const at = box ?? table.size - 1;
  const ways = table.ways[at]!;
  const some = useMemo(() => (done >= 0 && ways < 9e15 ? table.some(at, 6) : []), [table, at, done, ways]);
  const word = done > 0 ? table.words[done - 1]!.word : null;
  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const [x, y] = [Math.floor(((e.clientX - r.left) / r.width) * plan.cols), Math.floor(((e.clientY - r.top) / r.height) * plan.rows)];
    setBox(plan.at[Math.max(0, Math.min(plan.rows - 1, y)) * plan.cols + Math.max(0, Math.min(plan.cols - 1, x))]!);
  };
  return (
    <div ref={frame} className="space-y-4">
      {!whole && (
        <p className="rounded-[10px] bg-white/70 px-3 py-2 text-[15px]">
          The table for all of it has {boxes(lettersOf(text)) < 1e15 ? commas(boxes(lettersOf(text))) : `about 10^${Math.round(Math.log10(boxes(lettersOf(text))))}`} boxes. This is the one for “{shown.trim()}.”
        </p>
      )}
      <p className="text-[clamp(1.4rem,6vw,2.2rem)] leading-[1.05] font-[760] tracking-[-0.04em]">
        {over ? `All ${commas(done)} words have gone by` : word ? <>Adding <span className="text-accent">{word}</span></> : 'Nothing yet'}
      </p>
      <div ref={look}>
        <canvas ref={canvas} style={{ height }} className="block w-full cursor-crosshair" role="img" aria-label={`A table of ${commas(table.size)} boxes. The last one, for the whole text, has ${commas(table.ways[table.size - 1]!)}.`} onPointerDown={pick} onPointerMove={(e) => e.pointerType === 'mouse' && pick(e)} onPointerLeave={(e) => e.pointerType === 'mouse' && setBox(null)} />
      </div>
      <div className="min-h-[6.5rem] text-[15px]/[1.45]">
        <p className="text-[17px] font-bold">
          {box === 0 ? 'No letters left' : box === null || box === table.size - 1 ? 'The last box, for the whole text' : [...table.spell(at)].sort().join(' ')}: {ways === 1 ? '1 way' : `${commas(ways)} ways`}
        </p>
        <p className="mt-0.5">{at === 0 ? 'This is where every anagram ends, so it starts with one way.' : ways === 0 ? 'No words so far spell exactly these letters.' : `${some.map((r) => r.join(' ')).join(', ')}${ways > some.length ? ', and so on' : ''}`}</p>
      </div>
      <input type="range" min={0} max={table.words.length} value={done} aria-label="How many words have gone by" className="turn-range w-full" onChange={(e) => { setGoing(false); to(Number(e.target.value)); }} />
      <div className="flex flex-wrap gap-2">
        <Press main onClick={() => { if (going) setGoing(false); else { if (over) to(0); setGoing(true); } }}>{going ? 'Pause' : over ? 'Fill it again' : 'Go on'}</Press>
        <Press onClick={() => { setGoing(false); to(Math.min(table.words.length, done + 1)); }} disabled={over}>One word</Press>
        <Press onClick={() => { setGoing(false); to(table.words.length); }} disabled={over}>To the end</Press>
      </div>
      {over && whole && said.total !== null && table.ways[table.size - 1]! < 9e15 && (
        <p className="rounded-[10px] bg-white px-3.5 py-3 text-[15px]/[1.45]">
          The last box says <b>{commas(table.ways[table.size - 1]!)}</b>
          {said.own ? <>. One of those is the text itself, so that leaves <b>{commas(table.ways[table.size - 1]! - 1)}</b></> : null}. The search’s own engine, which fills the same table in its own code, says <b>{commas(said.total)}</b>, and took {spent(said.ms)}.
        </p>
      )}
    </div>
  );
}

/* ---------- the race ---------- */

function Lane({ name, says, share, over }: { name: string; says: ReactNode; share: number; over: boolean }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[17px] font-bold">{name}</p>
      <div className="h-9 overflow-hidden rounded-[8px] bg-black/15">
        <div className={`h-full rounded-[8px] ${over ? 'bg-white' : 'bg-ink'}`} style={{ width: `max(${share > 0 ? '3px' : '0px'}, ${Math.min(100, share * 100)}%)` }} />
      </div>
      <p className="min-h-[2.8em] text-[15px]/[1.4]">{says}</p>
    </div>
  );
}

const RACED = 'it was the best of times it was the worst of times';
const SECONDS = 10;

function Race({ text, ask }: { text: string; ask: Ask }) {
  const own = text.trim() === FIRST ? RACED : text.trim();
  const [race, setRace] = useState(own);
  useEffect(() => setRace(own), [own]);
  const [said, setSaid] = useState<Said | null>(null);
  const [heard, setHeard] = useState<{ orders: Heard | null; words: Heard | null }>({ orders: null, words: null });
  const [running, setRunning] = useState(false);
  const runners = useRef<Worker[]>([]);
  const stop = useCallback(() => {
    for (const r of runners.current) r.terminate();
    runners.current = [];
    setRunning(false);
  }, []);
  useEffect(() => stop, [stop]);
  useEffect(() => {
    stop();
    setSaid(null);
    setHeard({ orders: null, words: null });
  }, [race, stop]);

  const start = async () => {
    stop();
    setHeard({ orders: null, words: null });
    setRunning(true);
    const read = await ask<'read'>({ k: 'read', text: race }).catch(() => null);
    if (!read) return setRunning(false);
    setSaid(read);
    let left = 2;
    for (const how of ['orders', 'words'] as const) {
      const w = new Worker(new URL('./race.worker.ts', import.meta.url), { type: 'module' });
      runners.current.push(w);
      w.onmessage = ({ data }: MessageEvent<Heard>) => {
        setHeard((h) => ({ ...h, [how]: data }));
        if (data.over || data.ms > SECONDS * 1000) {
          w.terminate();
          if (--left === 0) setRunning(false);
        }
      };
      w.postMessage({ how, letters: read.letters, words: read.words } satisfies Run);
    }
  };
  const letters = lettersOf(race);
  const says = (h: Heard | null, all: bigint | null, what: string) => {
    if (!h) return all === null ? '' : `${commas(all)} to go through`;
    if (h.over) return `Done: ${commas(h.done)} ${what} in ${spent(h.ms)}`;
    const rate = h.done / h.ms;
    const togo = all === null ? null : (Number(all) - h.done) / rate / 1000;
    return (
      <>
        {commas(h.done)}{all === null ? '' : ` of ${commas(all)}`} {what}.{' '}
        {togo !== null && <b>{running ? 'At this speed, ' : 'Stopped there. At that speed, '}{togo < 1 ? 'a moment' : reading(BigInt(Math.ceil(togo)))} to go.</b>}
      </>
    );
  };
  const all = letters ? orders(letters) : 0n;
  const total = said?.total ? BigInt(said.total) + (said.own ? 1n : 0n) : null;
  const share = (h: Heard | null, n: bigint | null) => (h ? (h.over ? 1 : n ? h.done / Number(n) : 0) : 0);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {[...new Set(['dormitory', 'the meaning of life', 'it was the best of times', RACED, own])].map((t) => (
          <Press key={t} pressed={t === race} onClick={() => setRace(t)} className="max-w-full"><span className="truncate">{t}</span></Press>
        ))}
      </div>
      <Lane name="Every order of the letters" says={says(heard.orders, all, 'orders')} share={share(heard.orders, all)} over={heard.orders?.over ?? false} />
      <Lane name="One anagram after another" says={heard.words || total !== null ? says(heard.words, total, 'anagrams') : 'Nobody knows how many until they’re counted'} share={share(heard.words, total)} over={heard.words?.over ?? false} />
      <Lane name="The table" says={!said ? 'Counts them without writing one down' : said.total === null ? 'Too many letters to count exactly' : <b>Done: {commas(said.total)} anagrams counted in {spent(said.ms)}</b>} share={said?.total ? 1 : 0} over={said?.total != null} />
      <Press main={false} disabled={!letters} onClick={() => (running ? stop() : void start())} className="!border-ink !bg-ink !text-white">{running ? 'Stop' : heard.orders ? 'Race again' : 'Race'}</Press>
    </div>
  );
}

/* ---------- any one ---------- */

function Any({ text, said, ask }: { text: string; said: Said; ask: Ask }) {
  const total = BigInt(said.total ?? 0);
  const [at, setAt] = useState<bigint>(() => (total * 5n) / 8n);
  const [way, setWay] = useState<{ rungs: readonly Rung[]; words: readonly string[] } | null>(null);
  const [frame, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const asking = useRef<{ busy: boolean; next: bigint | null }>({ busy: false, next: null });
  useEffect(() => setAt((total * 5n) / 8n), [said]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const a = asking.current;
    a.next = at;
    if (a.busy || total === 0n) return;
    a.busy = true;
    void (async () => {
      while (a.next !== null) {
        const n = a.next;
        a.next = null;
        const r = await ask<'way'>({ k: 'way', text: text.trim(), at: String(n) }).catch(() => null);
        if (r) setWay(r);
      }
      a.busy = false;
    })();
  }, [at, total, text, ask]);
  const height = way ? ladderHeight(way.rungs.length) : 0;
  useLayoutEffect(() => {
    if (canvas.current && way && width > 0) drawLadder(pen(canvas.current, height), way.rungs, '#17171c');
  }, [way, width, height]);
  if (total === 0n) return <p className="text-[17px]">{said.total === null ? 'That text is too long to file. Try a shorter one.' : 'Nothing else spells those letters.'}</p>;
  const by = (n: bigint) => setAt((a) => (a + n + total) % total);
  return (
    <div ref={frame} className="space-y-4">
      <div className="min-h-[5.6rem]" aria-live="polite">
        <p className="text-[15px] font-semibold">Number {commas(at + 1n)} of {commas(total)}</p>
        <p className="mt-1 text-[clamp(1.5rem,6.4vw,2.6rem)] leading-[1.04] font-[760] tracking-[-0.04em] break-words">{way?.words.join(' ')}</p>
      </div>
      <input type="range" min={0} max={1000} value={Number((at * 1000n) / total)} aria-label="Which anagram" className="turn-range w-full" onChange={(e) => { const n = (total * BigInt(e.target.value)) / 1000n; setAt(n >= total ? total - 1n : n); }} />
      <div className="flex flex-wrap gap-2">
        <Press onClick={() => by(-1n)}>Back one</Press>
        <Press onClick={() => by(1n)}>On one</Press>
        <Press onClick={() => setAt(((crypto.getRandomValues(new BigUint64Array(2))[0]! << 40n) ^ crypto.getRandomValues(new BigUint64Array(1))[0]!) % total)}>Any one</Press>
      </div>
      <canvas ref={canvas} style={{ height }} className="block w-full" role="img" aria-label={way ? `Down to it: ${way.rungs.map((r) => `${r.steps[r.chosen]!.word}, one of ${r.steps.length} words`).join('; ')}` : ''} />
    </div>
  );
}

/* ---------- the best first ---------- */

function First({ best, text }: { best: { best: readonly Best[]; ms: number } | null; text: string }) {
  if (!best) return <p className="text-[17px]">Weighing…</p>;
  if (best.best.length === 0) return <p className="text-[17px]">Nothing to weigh.</p>;
  const most = Math.max(...best.best.map((b) => b.rare + b.odd));
  return (
    <div className="space-y-5">
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-[15px] font-semibold">
        <span className="flex items-center gap-2"><i className="size-3.5 rounded-[3px] bg-yellow" /> how rare its words are</span>
        <span className="flex items-center gap-2"><i className="size-3.5 rounded-[3px] bg-pink" /> how oddly it reads</span>
      </p>
      <ol className="space-y-3.5">
        {best.best.map((b) => (
          <li key={b.words.join(' ')}>
            <a href={buildHref(text.trim(), b.words.join(' '))} className="group block">
              <span className="text-[clamp(1.25rem,5.2vw,1.8rem)] leading-[1.1] font-bold tracking-[-0.03em] group-hover:underline">{b.words.join(' ')}</span>
              <span className="mt-1.5 flex h-3 gap-px" role="img" aria-label={`Rare words ${b.rare.toFixed(1)}, odd reading ${b.odd.toFixed(1)}`}>
                <i className="h-full rounded-l-[3px] bg-yellow" style={{ width: `${(100 * b.rare) / most}%` }} />
                <i className="h-full rounded-r-[3px] bg-pink" style={{ width: `${(100 * b.odd) / most}%` }} />
              </span>
            </a>
          </li>
        ))}
      </ol>
      <p className="text-[15px] opacity-80">Found in {spent(best.ms)}.</p>
    </div>
  );
}

/* ---------- the page ---------- */

export function Engine() {
  const ask = useEngine();
  const [text, setText] = useState(() => plain(readHash()) || FIRST);
  const [said, setSaid] = useState<{ text: string; said: Said } | null>(null);
  const [best, setBest] = useState<{ best: readonly Best[]; ms: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    history.replaceState(null, '', location.pathname + (text.trim() === FIRST ? '' : `#${new URLSearchParams({ t: text.trim() })}`));
    if (!lettersOf(text)) return;
    let live = true;
    const wait = setTimeout(() => {
      void (async () => {
        try {
          const read = await ask<'read'>({ k: 'read', text: text.trim() });
          if (!live) return;
          setFailed(false);
          setSaid({ text: text.trim(), said: read });
          setBest(null);
          const found = await ask<'best'>({ k: 'best', text: text.trim() });
          if (live) setBest(found);
        } catch {
          if (live) setFailed(true);
        }
      })();
    }, said ? 350 : 0);
    return () => { live = false; clearTimeout(wait); };
  }, [text, ask]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const back = () => setText(plain(readHash()) || FIRST);
    addEventListener('hashchange', back);
    return () => removeEventListener('hashchange', back);
  }, []);

  const on = said?.said ?? null;
  const now = said?.text ?? text;
  const n = lettersOf(now).length;
  return (
    <Room wide name="The Engine" lead="How the search counts every anagram without writing one down, goes straight to any of them, and puts the best first. Each step here runs on your own text.">
      <div className="mx-auto max-w-6xl space-y-3 px-6 pt-8 pb-14">
        <TextLine label="Your text" value={text} onChange={(v) => setText(plain(v))} />
        <div className="flex flex-wrap gap-2">
          {TRY.map((t) => <Press key={t} pressed={t === text.trim()} onClick={() => setText(t)}>{t}</Press>)}
        </div>
        {failed && <p role="alert" className="text-[15px] text-accent">The dictionary didn’t load. Check the connection and type again.</p>}
      </div>

      <Band className="bg-yellow text-ink" title="Order doesn’t matter" demo={<Letters key={now} text={now} other={best?.best[0]?.words.join(' ').replace(/'/g, '') ?? null} />}>
        <p>Sort the letters of a text and of its anagram, and you get the same row. So the engine forgets the order and keeps one thing: how many of each letter there are.</p>
      </Band>

      <Band className="bg-night text-white" title="Most words drop out" demo={on ? <Dictionary said={on} ask={ask} /> : <div className="aspect-[1/1.05] sm:aspect-[4/3]" />}>
        <p>A word is out if it has a letter the text doesn’t, or needs one more times than the text has it. What’s left is every word that could be part of an anagram.</p>
      </Band>

      <Band className="bg-sky text-ink" title="Count what can be left" demo={on ? <Counting key={now} text={now} said={on} /> : null}>
        <p>
          {n > 0 && boxes(lettersOf(now)) < 1e15 ? <>There are only <b>{commas(boxes(lettersOf(now)))}</b> different handfuls of letters you could have left while spelling “{now}.” Each gets a box, and the box holds how many sets of words spell exactly that handful.</> : <>Every handful of letters you could have left gets a box, and the box holds how many sets of words spell exactly that handful.</>}
        </p>
        <p>The words go by one at a time. Each one adds, to every box, what’s in the box you’d land in by taking that word away. It’s how you’d count the ways to make change, with words for coins.</p>
        <p>When the last word has gone by, the last box has the answer. Press any box to see what it counts.</p>
      </Band>

      <Band className="bg-orange text-ink" title="Why not just list them?" demo={<Race text={now} ask={ask} />}>
        <p>You could try every order of the letters, or build the anagrams one after another. Both work, and both take as long as there are things to go through.</p>
        <p>The table’s size depends on the letters, not on how many anagrams there are. This is a real race on your device: all three do the work, for up to {SECONDS} seconds.</p>
      </Band>

      <Band className="bg-lilac text-ink" title="Go straight to any one" demo={on ? <Any key={now} text={now} said={on} ask={ask} /> : null}>
        <p>The table also says how many anagrams go on from each word. That puts every anagram in one long list with a fixed order, and nobody has to write the list out.</p>
        <p>To find a number, look at the first bar: each word is as wide as the anagrams filed under it. Open the one your number falls in, and do it again until the letters run out.</p>
        <p>It works backward too, so any anagram has its number. <a href={`/every#${new URLSearchParams({ t: now })}`} className="font-semibold underline underline-offset-4">See all of them on one sheet.</a></p>
      </Band>

      <Band className="bg-green text-white" title="The best come first" demo={<First best={best} text={now} />}>
        <p>Every word has a price: the less it’s used, the more it costs. A row of words costs more the odder it reads, by a small grammar of English written for this.</p>
        <p>The table is filled a second time, now with the least each handful can cost. So before the search takes a word, it knows the best that way could end, and it never walks into a dead end.</p>
        <p>A word costs more each time it comes back, so the first few don’t all say the same thing.</p>
        <p><a href={searchHref(now, null)} className="font-semibold underline underline-offset-4">Search all of them.</a></p>
      </Band>
    </Room>
  );
}
