import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DEFAULT_QUERY, type ArsMagnaClient, type Query } from '@ars-magna/engine';

import { displayWord, formsIn } from '../../lib/forms.ts';
import { buildHref } from '../../lib/urlState.ts';
import { useClient } from '../useClient.ts';
import { glyphs } from './glyphs.ts';
import { Painter } from './paint.ts';
import { area, between, covers, divide, length, reading, root, SLIP, type Block, type View } from './sheet.ts';

const FIRST = 'it was the best of times it was the worst of times';
const TRY = ['the meaning of life', 'once upon a time in the west', 'dormitory', FIRST];

const readHash = () => new URLSearchParams(location.hash.slice(1)).get('t') ?? '';
/** An anagram the address asks to be shown on the sheet. */
const readFind = () => new URLSearchParams(location.hash.slice(1)).get('f') ?? '';
const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9$!@&]/g, '');
const query = (text: string): Query => ({ ...DEFAULT_QUERY, input: text });
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const figures = (n: bigint) => n.toLocaleString('en-US');

type Sheet = { readonly text: string; readonly total: bigint; readonly block: Block };
type Note = { readonly at: string; readonly wide: string; readonly slide: number };

/** Fills in the sheet from the top down to the slip a path leads to. */
async function descend(client: ArsMagnaClient, sheet: Sheet, path: readonly number[]): Promise<Block> {
  let block = sheet.block;
  for (const id of path) {
    if (!block.under) divide(block, (await client.under(query(sheet.text), block.path)) ?? []);
    const next = block.under!.find((b) => b.path.at(-1) === id);
    if (!next) break;
    block = next;
  }
  return block;
}

export function Every() {
  const { client, failed } = useClient();
  const spelled = useCallback((word: string) => (client ? displayWord(formsIn(client.status), word) : word), [client]);
  const [text, setText] = useState(() => readHash() || FIRST);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [caption, setCaption] = useState<string | null>(null);
  const [note, setNote] = useState<Note>({ at: '', wide: '', slide: 1 });
  const [mark, setMark] = useState<Block | null>(null);
  const [wanted, setWanted] = useState(readFind);
  const sought = useRef(wanted);
  const [answer, setAnswer] = useState<string | null>(null);
  const [touring, setTouring] = useState(false);

  const stage = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const above = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const it = useRef({
    painter: null as Painter | null,
    sheet: null as Sheet | null,
    view: { x: 0, y: 0, w: 1 } as View,
    home: { x: 0, y: 0, w: 1 } as View,
    slip: 0.09,
    middle: 0,
    near: { x: 0, y: 0 },
    mark: null as Block | null,
    dirty: true,
    waiting: 0,
    trip: null as { from: View; to: View; start: number; ms: number; done?: () => void; say?: (v: View) => void } | null,
  });

  /** Where the sheet stands when all of it is in view, between what is above and below it. */
  const measure = useCallback((s: Sheet, relay: boolean) => {
    const box = stage.current!.getBoundingClientRect();
    const wide = box.width >= 900;
    const [top, foot] = [above.current?.offsetHeight ?? 0, below.current?.offsetHeight ?? 0];
    const [hi, lo] = [top + (wide ? 34 : 26), box.height - foot - (wide ? 44 : 32)];
    const room = Math.max(160, lo - hi);
    const [w, h] = [box.width - (wide ? 120 : 24), room];
    if (relay) s = { ...s, block: root(s.total, Math.max(0.5, Math.min(2.4, w / h))) };
    const b = s.block;
    it.current.middle = hi + room / 2;
    it.current.home = { x: b.x + b.w / 2, y: b.y + b.h / 2, w: Math.max((b.w * box.width) / w, (b.h * box.width) / h) };
    it.current.slip = (Math.sqrt(SLIP * 4) * box.width) / Math.min(box.width * 0.8, 560);
    it.current.dirty = true;
    return s;
  }, []);

  const go = useCallback((to: View, ms?: number, done?: () => void, say?: (v: View) => void) => {
    const s = it.current;
    const steps = Math.abs(Math.log(to.w / s.view.w)) + Math.hypot(to.x - s.view.x, to.y - s.view.y) / Math.max(to.w, s.view.w);
    if (calm() || steps < 1e-6) {
      s.trip = null;
      s.view = to;
      s.dirty = true;
      done?.();
      return;
    }
    s.trip = { from: s.view, to, start: performance.now(), ms: ms ?? Math.min(7000, 420 + 300 * steps), ...(done ? { done } : {}), ...(say ? { say } : {}) };
  }, []);

  /** A block, and as much round it as shows it is one of many. */
  const around = useCallback((b: Block): View => {
    const { width, height } = stage.current!.getBoundingClientRect();
    const tall = height - (above.current?.offsetHeight ?? 0) - (below.current?.offsetHeight ?? 0) - 40;
    return { x: b.x + b.w / 2, y: b.y + b.h / 2, w: Math.max(b.w / 0.86, (b.h * width) / (Math.max(120, tall) * 0.9), it.current.slip * 0.75) };
  }, []);

  const settle = useCallback((b: Block | null) => {
    it.current.mark = b;
    if (b) it.current.near = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    it.current.dirty = true;
    setMark(b);
  }, []);

  // The engine and the painter, then the sheet for each text once the typing stops.
  useEffect(() => {
    if (!client) return;
    let live = true;
    const wait = setTimeout(() => {
      void (async () => {
        try {
          if (!it.current.painter) {
            const made = await glyphs();
            it.current.painter ??= new Painter(base.current!, over.current!, made);
            it.current.painter.spelled = spelled;
          }
        } catch {
          if (live) setTrouble('This browser can’t draw the sheet: it needs WebGL 2.');
          return;
        }
        if (!live) return;
        if (!letters(text)) {
          it.current.sheet = null;
          it.current.dirty = true;
          setSheet(null);
          setTrouble(null);
          return;
        }
        const level = await client.under(query(text), []).catch(() => null);
        if (!live) return;
        const total = level?.reduce((s, w) => s + BigInt(w.ways), 0n) ?? 0n;
        if (!level || total === 0n) {
          const about = level ? '0' : ((await client.count(query(text)).catch(() => null))?.total ?? '');
          if (!live) return;
          it.current.sheet = null;
          it.current.dirty = true;
          setSheet(null);
          setTrouble(level ? 'Nothing else spells those letters.' : `That has ${about ? `about ${about.replace(/^[~>]/, '').replace(/\B(?=(\d{3})+$)/g, ',')} anagrams, ` : ''}too many to lay out one by one. Up to about 40 letters fit.`);
          return;
        }
        setTrouble(null);
        const first = it.current.sheet === null;
        const made = measure({ text, total, block: root(total, 1) }, true);
        divide(made.block, level);
        it.current.sheet = made;
        it.current.trip = null;
        settle(null);
        setAnswer(null);
        setSheet(made);
        const looked = sought.current;
        sought.current = '';
        if (looked) {
          const words = looked.toLowerCase().split(/\s+/).map(letters).filter(Boolean);
          const place = await client.place(query(text), words).catch(() => null);
          if (!live || it.current.sheet !== made) return;
          it.current.view = it.current.home;
          it.current.dirty = true;
          if (place) {
            const slip = await descend(client, made, place.path);
            if (!live || it.current.sheet !== made) return;
            slip.says = words;
            settle(slip);
            go(around(slip));
          } else setAnswer('That anagram isn’t on this sheet. It uses the Standard dictionary.');
          return;
        }
        const said: string[][] = await client.finish(query(text), 1).catch(() => []);
        const row = said[0];
        const place = row && (await client.place(query(text), row).catch(() => null));
        if (!live || it.current.sheet !== made) return;
        if (place) {
          const slip = await descend(client, made, place.path);
          slip.says ??= row;
          it.current.near = { x: slip.x + slip.w / 2, y: slip.y + slip.h / 2 };
          if (first && !calm() && total > 200n) {
            settle(slip);
            it.current.view = around(slip);
            it.current.dirty = true;
            setTouring(true);
            const opening = `One anagram of ${text.length > 60 ? 'your text.' : `“${text}.”`}`;
            setCaption(opening);
            await new Promise((r) => setTimeout(r, 2300));
            if (!live || it.current.sheet !== made || it.current.trip) return;
            measure(made, false);
            const home = it.current.home;
            const steps = Math.log(home.w / it.current.view.w);
            go(home, Math.min(13000, 900 + steps * 640), () => { setTouring(false); setCaption(null); settle(null); measure(made, false); }, (v) => {
              const far = Math.log(v.w / it.current.slip) / Math.log(home.w / it.current.slip);
setCaption(far < 0.1 ? opening : far < 0.36 ? 'Every other one gets a slip the same size.' : far < 0.66 ? 'The ones that share a word lie together.' : far < 0.985 ? 'Still going.' : 'That’s all of them.');
            }); // prettier-ignore
            return;
          }
        }
        it.current.view = it.current.home;
        it.current.dirty = true;
      })();
    }, it.current.sheet ? 420 : 0);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [client, text, measure, settle, around, go]);

  useEffect(() => {
    const next = text === FIRST ? '' : `#${new URLSearchParams({ t: text })}`;
    history.replaceState(null, '', location.pathname + next);
  }, [text]);
  useEffect(() => {
    const back = () => setText(readHash() || FIRST);
    addEventListener('hashchange', back);
    return () => removeEventListener('hashchange', back);
  }, []);

  // When all of it is in view and the page changes shape, the sheet is still all in view.
  useLayoutEffect(() => {
    if (!sheet) return;
    const again = () => {
      const s = it.current;
      const was = s.view.w >= s.home.w * 0.98;
      measure(sheet, false);
      if (was && !s.trip) s.view = s.home;
      else if (s.trip && s.trip.to.w >= s.home.w * 0.9) s.trip.to = s.home;
    };
    const watch = new ResizeObserver(again);
    for (const e of [stage, above, below]) if (e.current) watch.observe(e.current);
    return () => watch.disconnect();
  }, [sheet, measure]);

  // The drawing: only when something has changed.
  useEffect(() => {
    let frame = 0;
    let told = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const s = it.current;
      if (!s.painter || !client) return;
      if (!s.sheet) {
        if (s.dirty) s.painter.clear();
        s.dirty = false;
        return;
      }
      if (s.trip) {
        const t = Math.min(1, (now - s.trip.start) / s.trip.ms);
        const soft = 0.2;
        const eased = t < soft ? t ** 2 / (2 * soft * (1 - soft)) : t > 1 - soft ? 1 - (1 - t) ** 2 / (2 * soft * (1 - soft)) : (t - soft / 2) / (1 - soft);
        s.view = between(s.trip.from, s.trip.to, eased);
        s.dirty = true;
        s.trip.say?.(s.view);
        if (t >= 1) {
          const { done } = s.trip;
          s.trip = null;
          done?.();
        }
      }
      if (!s.dirty) {
        last = now;
        return;
      }
      s.dirty = false;
      const { width, height } = stage.current!.getBoundingClientRect();
      const seen = s.painter.draw(s.sheet.block, s.view, width, height, Math.min(4, devicePixelRatio || 1), s.mark, s.near, s.middle, now - last);
      last = now;
      if (seen.moving) s.dirty = true;
      const made = s.sheet;
      const q = query(made.text);
      for (const b of seen.ask.slice(0, Math.max(0, 5 - s.waiting))) {
        b.asked = true;
        s.waiting++;
        void client.under(q, b.path).then((level) => level && divide(b, level)).catch(() => { b.asked = false; }).finally(() => { s.waiting--; s.dirty = true; }); // prettier-ignore
      }
      const read = seen.read.slice(0, 40);
      if (read.length && s.waiting < 8) {
        for (const b of read) b.asked = true;
        s.waiting++;
        void client.places(q, read.map((b) => b.at)).then((rows) => rows.forEach((r, i) => { read[i]!.says = r; })).catch(() => {}).finally(() => { s.waiting--; s.dirty = true; }); // prettier-ignore
      }
      if (now - told > 90 || !s.trip) {
        told = now;
        let b = made.block;
        for (;;) {
          const c = b.under?.find((c) => s.view.x >= c.x && s.view.x < c.x + c.w && s.view.y >= c.y && s.view.y < c.y + c.h);
          if (!c || (c.w < s.view.w * 0.5 && c.h < s.view.w * 0.5)) break;
          b = c;
        }
        const names: string[] = [];
        for (let c: Block | null = b; c?.up; c = c.up) names.unshift(c.word);
        const slide = Math.log(s.view.w / s.slip) / Math.log(s.home.w / s.slip);
        setNote({ at: names.length && b.ways > 1n ? `${names.join(' + ')}: ${figures(b.ways)}` : '', wide: length(s.view.w), slide: Math.max(0, Math.min(1, slide)) });
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [client]);

  const stop = () => {
    it.current.trip = null;
    if (touring) {
      setTouring(false);
      setCaption(null);
    }
  };
  const zoom = useCallback((by: number, px?: number, py?: number) => {
    const s = it.current;
    const { width } = stage.current!.getBoundingClientRect();
    const w = Math.max(s.slip * 0.5, Math.min(s.home.w * 5, s.view.w * by));
    const [dx, dy] = [((px ?? width / 2) - width / 2) / width, ((py ?? s.middle) - s.middle) / width];
    s.view = { x: s.view.x + dx * (s.view.w - w), y: s.view.y + dy * (s.view.w - w), w };
    s.dirty = true;
  }, []);

  const press = useCallback(
    (px: number, py: number) => {
      const s = it.current;
      if (!s.sheet) return;
      const { width } = stage.current!.getBoundingClientRect();
      const [x, y] = [s.view.x + ((px - width / 2) / width) * s.view.w, s.view.y + ((py - s.middle) / width) * s.view.w];
      const inside = (b: Block) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
      let b: Block = s.sheet.block;
      if (!inside(b)) return go(s.home);
      // The smallest block there that can be made out.
      for (let c = b.under?.find(inside); c && (c.w / s.view.w) * width > 9; c = b.under?.find(inside)) {
        b = c;
        if ((Math.sqrt(b.w * b.h) / s.view.w) * width < 128) break;
      }
      settle(b.ways === 1n ? b : null);
      s.near = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      go(b.up === null ? s.home : around(b));
    },
    [go, settle, around],
  );

  // Fingers, mouse, and wheel.
  useEffect(() => {
    const el = over.current!;
    const down = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let slide = { x: 0, y: 0, at: 0 };
    const spot = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }; // prettier-ignore
    const start = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      if (!down.size) moved = 0;
      down.set(e.pointerId, spot(e));
      stop();
      slide = { x: 0, y: 0, at: e.timeStamp };
    };
    const move = (e: PointerEvent) => {
      const was = down.get(e.pointerId);
      if (!was) return;
      const now = spot(e);
      const s = it.current;
      const { width } = el.getBoundingClientRect();
      const k = s.view.w / width;
      if (down.size === 1) {
        const [dx, dy] = [now.x - was.x, now.y - was.y];
        moved += Math.abs(dx) + Math.abs(dy);
        s.view = { ...s.view, x: s.view.x - dx * k, y: s.view.y - dy * k };
        const dt = Math.max(1, e.timeStamp - slide.at);
        slide = { x: slide.x * 0.6 + (dx / dt) * 0.4, y: slide.y * 0.6 + (dy / dt) * 0.4, at: e.timeStamp };
      } else {
        const other = [...down].find(([id]) => id !== e.pointerId)![1];
        moved += 99;
        const [a, b] = [Math.hypot(was.x - other.x, was.y - other.y), Math.hypot(now.x - other.x, now.y - other.y)];
        const [mx, my] = [(now.x + other.x) / 2, (now.y + other.y) / 2];
        s.view = { ...s.view, x: s.view.x - ((now.x - was.x) / 2) * k, y: s.view.y - ((now.y - was.y) / 2) * k };
        if (a > 4 && b > 4) zoom(a / b, mx, my);
      }
      down.set(e.pointerId, now);
      s.dirty = true;
    };
    const end = (e: PointerEvent) => {
      const at = down.get(e.pointerId);
      down.delete(e.pointerId);
      if (!at || down.size) return;
      if (moved < 8 && e.type === 'pointerup') return press(at.x, at.y);
      const s = it.current;
      const speed = Math.hypot(slide.x, slide.y);
      if (speed > 0.25 && e.timeStamp - slide.at < 60 && moved < 5000 && !calm()) {
        const k = (s.view.w / el.getBoundingClientRect().width) * 190;
        const from = s.view;
        s.trip = { from, to: { ...from, x: from.x - slide.x * k, y: from.y - slide.y * k }, start: performance.now() - 210, ms: 620 };
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      stop();
      const p = spot(e);
      zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.0045)), p.x, p.y);
    };
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', start);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      el.removeEventListener('wheel', wheel);
    };
  });

  const visit = async (path: readonly number[], says: readonly string[] | null) => {
    if (!client || !it.current.sheet) return;
    const made = it.current.sheet;
    const slip = await descend(client, made, path);
    if (it.current.sheet !== made) return;
    if (says) slip.says = says;
    stop();
    settle(slip);
    go(around(slip));
  };
  const find = async () => {
    if (!client || !sheet || !letters(wanted)) return;
    const sorted = (s: string) => [...letters(s)].sort().join('');
    if (sorted(wanted) !== sorted(sheet.text)) return setAnswer('That isn’t an anagram of the text: the letters differ.');
    const words = wanted.toLowerCase().split(/\s+/).map(letters).filter(Boolean);
    const at = await client.place(query(sheet.text), words).catch(() => null);
    if (!at) return setAnswer('The letters match, but a word isn’t in the Standard dictionary, or it’s the text itself.');
    setAnswer(null);
    (document.activeElement as HTMLElement | null)?.blur();
    await visit(at.path, words);
  };
  const any = async () => {
    if (!client || !sheet) return;
    const pool = crypto.getRandomValues(new BigUint64Array(2));
    const at = ((pool[0]! << 64n) | pool[1]!) % sheet.total;
    const [row] = await client.places(query(sheet.text), [at]);
    const place = row && (await client.place(query(sheet.text), row));
    if (!place) return any();
    setAnswer(null);
    await visit(place.path, row);
  };

  const field = 'h-11 w-full min-w-0 rounded-[10px] border border-rule bg-ground px-3 text-base text-ink outline-none placeholder:text-ink-faint focus:border-accent';
  const button = 'h-11 shrink-0 rounded-[10px] px-4 text-[15px] font-semibold whitespace-nowrap transition-colors duration-150 disabled:opacity-40';
  const said = caption ?? (sheet ? `${figures(sheet.total)} ${sheet.total === 1n ? 'anagram' : 'anagrams'}` : failed ? 'The dictionary didn’t load.' : trouble ? 'No sheet for that' : letters(text) ? 'Counting…' : 'Type anything');
  const size = Number(sheet?.total ?? 0n) * SLIP;

  return (
    <div ref={stage} className="fixed inset-0 touch-none overflow-hidden bg-ground select-none">
      <canvas ref={base} className="absolute inset-0 size-full" />
      <canvas
        ref={over}
        tabIndex={0}
        role="img"
        aria-label={sheet ? `Every anagram of ${sheet.text}, ${figures(sheet.total)} of them, each with its own slip on one sheet. Plus and minus zoom, arrows move, and 0 shows all of it.` : 'The sheet of anagrams'}
        className="absolute inset-0 size-full cursor-grab outline-none active:cursor-grabbing"
        onKeyDown={(e) => {
          const s = it.current;
          const step = s.view.w * 0.14;
          const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
          if (e.key === '+' || e.key === '=') zoom(1 / 1.5);
          else if (e.key === '-') zoom(1.5);
          else if (e.key === '0') go(s.home);
          else if (move[e.key]) s.view = { ...s.view, x: s.view.x + move[e.key]![0], y: s.view.y + move[e.key]![1] };
          else return;
          e.preventDefault();
          s.dirty = true;
        }}
      />

      <div ref={above} className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-1.5 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-5">
        <a href="/rooms" className="raised pointer-events-auto flex h-10 items-center gap-2 rounded-[10px] px-3 text-[15px] font-semibold text-ink-soft hover:text-ink">
          <span aria-hidden="true">←</span> Rooms
        </a>
        <h1 className="sr-only">Every One</h1>
        <p aria-live="polite" className="max-w-full rounded-[10px] bg-white px-3 pt-1.5 pb-2 text-[clamp(1.45rem,6.6vw,2.6rem)] leading-[1.02] font-[760] tracking-[-0.045em] break-words text-ink shadow-[var(--shadow-raised)]">
          {said}
        </p>
        {sheet && !touring && !mark && (
          <p className="max-w-[34rem] rounded-[10px] bg-white px-3 py-2 text-[15px]/[1.38] text-ink-soft shadow-[var(--shadow-raised)]">
            On slips the size of a fortune cookie’s, they’d cover {area(size)}: {covers(size)}. Reading one a second would take {reading(sheet.total)}.
          </p>
        )}
        {mark && !touring && sheet && (
          <div className="pointer-events-auto max-w-[34rem] rounded-[10px] bg-white px-3 py-2 text-[15px]/[1.38] text-ink-soft shadow-[var(--shadow-raised)]">
            <p>
              <b className="font-bold text-ink">{(mark.says ?? [mark.word]).map(spelled).join(' ')}</b> is number {figures(mark.at + 1n)}, in dictionary order.{' '}
              <a href={buildHref(sheet.text, (mark.says ?? []).map(spelled).join(' '))} className="underline decoration-rule-strong underline-offset-4 hover:text-accent">
                Open in Build
              </a>
            </p>
          </div>
        )}
        {trouble && <p className="max-w-[34rem] rounded-[10px] bg-white px-3 py-2 text-[15px]/[1.38] text-ink-soft shadow-[var(--shadow-raised)]">{trouble}</p>}
      </div>

      <div ref={below} className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
        <p className="pointer-events-none max-w-full truncate rounded-[8px] bg-white px-2.5 py-1 text-[13px] font-semibold text-ink shadow-[var(--shadow-raised)]">
          {note.at && <>{note.at} · </>}
          {note.wide} across
        </p>
        {touring ? (
          <button type="button" className={`${button} raised text-ink`} onClick={() => { stop(); settle(null); it.current.view = it.current.home; it.current.dirty = true; }}>
            Skip
          </button>
        ) : (
          <div className="raised grid w-full max-w-[56rem] gap-2 rounded-[18px] p-2.5 sm:grid-cols-[1fr_1fr_auto]">
            <label className="flex items-center gap-2">
              <span className="w-9 shrink-0 pl-1 text-[13px] font-semibold text-ink-soft">Text</span>
              <input className={field} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type anything" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} list="every-try" />
              <datalist id="every-try">{TRY.map((t) => <option key={t} value={t} />)}</datalist>
            </label>
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void find(); }}>
              <span className="w-9 shrink-0 pl-1 text-[13px] font-semibold text-ink-soft sm:w-auto">Find</span>
              <input className={field} value={wanted} onChange={(e) => { setWanted(e.target.value); setAnswer(null); }} placeholder="an anagram of it" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" aria-label="Find an anagram on the sheet" />
              <button type="submit" disabled={!sheet || !letters(wanted)} className={`${button} bg-ink text-white hover:bg-accent`}>Go</button>
            </form>
            <div className="flex items-center gap-2">
              <button type="button" disabled={!sheet} onClick={() => void any()} className={`${button} flex-1 bg-accent text-white hover:bg-accent-hover`}>Any one</button>
              <button type="button" disabled={!sheet} onClick={() => { settle(null); go(it.current.home); }} className={`${button} flex-1 bg-sunken text-ink hover:bg-rule`}>All of them</button>
            </div>
            {answer && <p role="status" className="px-1 text-[14px] text-accent sm:col-span-3">{answer}</p>}
            <label className="flex items-center gap-3 px-1 text-[13px] font-semibold text-ink-soft sm:col-span-3">
              One
              <input type="range" min={0} max={1000} value={Math.round(note.slide * 1000)} aria-label="How much of the sheet is in view" className="turn-range min-w-0 flex-1" onChange={(e) => {
                const s = it.current;
                stop();
                const w = s.slip * Math.pow(s.home.w / s.slip, Number(e.target.value) / 1000);
                const end = s.near;
                // Toward the slip last visited going in, and back to the middle going out.
                const f = Math.min(1, w / s.home.w);
                s.view = { x: end.x + (s.home.x - end.x) * f, y: end.y + (s.home.y - end.y) * f, w };
                s.dirty = true;
              }} />
              All
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
