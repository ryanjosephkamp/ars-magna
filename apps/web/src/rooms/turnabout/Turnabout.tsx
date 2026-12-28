import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useCopy } from '../../lib/useCopy.ts';
import { Press, Room, TextLine } from '../Room.tsx';
import { handOver } from '../save.ts';
import { inks } from '../strands/pen.ts';
import { INKS } from '../strands/inks.ts';
import { useAnagrams, useClient } from '../useClient.ts';
import { CLASSICS } from './classics.ts';
import { difference, floorPlan, readable } from './floor.ts';
import { Scene } from './scene.ts';
import { stl } from './stl.ts';

const [START] = CLASSICS;
const ink = inks(INKS);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const spell = (letters: string) => [...letters].join(', ');

function fromAddress(): readonly [string, string] {
  const params = new URLSearchParams(location.hash.slice(1));
  const [t, a] = [params.get('t'), params.get('a')];
  return t && a ? [t, a] : START!;
}

export function Turnabout() {
  const [[text, other], setTexts] = useState(fromAddress);
  const { client } = useClient();
  const answer = useAnagrams(client, text, 8, MULTI);
  const [first, second] = useMemo(() => [readable(text), readable(other)], [text, other]);
  const plan = useMemo(() => floorPlan(first, second), [first, second]);
  const off = useMemo(() => difference(first, second), [first, second]);
  const [turn, setTurn] = useState(0);
  const [broken, setBroken] = useState(false);
  const { copied, copy } = useCopy();
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Where the viewer stands and is walking to, and how fast; the page follows a step behind. */
  const walk = useRef({ at: 0, to: 0, speed: 0, held: false, scene: null as Scene | null, wake: () => {} });

  useEffect(() => {
    const page = canvas.current;
    if (!page) return;
    let scene: Scene;
    try {
      scene = new Scene(page);
    } catch {
      setBroken(true);
      return;
    }
    const w = walk.current;
    let frame = 0;
    let was = 0;
    const draw = (now: number) => {
      frame = 0;
      const dt = Math.min(0.04, was ? (now - was) / 1000 : 1 / 60);
      was = now;
      if (!w.held) {
        const steps = Math.ceil(dt / 0.008);
        for (let i = 0; i < steps; i++) {
          w.speed += ((w.to - w.at) * 26 - w.speed * 10.2) * (dt / steps);
          w.at += w.speed * (dt / steps);
        }
        if (calm() || (Math.abs(w.to - w.at) < 0.0004 && Math.abs(w.speed) < 0.002)) {
          w.at = w.to;
          w.speed = 0;
        }
      }
      scene.draw(w.at);
      setTurn(w.at);
      if (w.held || w.at !== w.to) wake();
      else was = 0;
    };
    const wake = () => {
      frame ||= requestAnimationFrame(draw);
    };
    Object.assign(w, { scene, wake });
    const fit = () => {
      scene.margin = page.clientWidth < 600 ? 20 : 56;
      scene.size(Math.min(4, devicePixelRatio || 1));
      wake();
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(page);
    const lost = (event: Event) => event.preventDefault();
    const back = () => {
      scene.make();
      wake();
    };
    page.addEventListener('webglcontextlost', lost);
    page.addEventListener('webglcontextrestored', back);
    // A first look around the corner, so that nobody takes the letters for flat ones.
    const peek = calm() ? null : setTimeout(() => ((w.to = 0.2), wake()), 900);
    const home = calm() ? null : setTimeout(() => (w.to === 0.2 && (w.to = 0), wake()), 2100);
    return () => {
      if (peek) clearTimeout(peek);
      if (home) clearTimeout(home);
      cancelAnimationFrame(frame);
      watch.disconnect();
      page.removeEventListener('webglcontextlost', lost);
      page.removeEventListener('webglcontextrestored', back);
      Object.assign(w, { scene: null, wake: () => {} });
    };
  }, []);

  useEffect(() => {
    const { scene, wake } = walk.current;
    if (plan.length === 0) return;
    scene?.show(plan, plan.map((b) => ink(b.t)));
    wake();
  }, [plan]);

  useEffect(() => {
    if (location.hash || text !== START![0]) history.replaceState(null, '', `#t=${encodeURIComponent(text)}&a=${encodeURIComponent(other)}`);
  }, [text, other]);

  const go = useCallback((to: number) => {
    walk.current.to = to;
    walk.current.held = false;
    walk.current.wake();
  }, []);

  const choose = (pair: readonly [string, string]) => {
    setTexts(pair);
    go(0);
  };

  // The blocks follow the finger: pulling them left brings their right side around.
  const pull = useRef<{ x: number; from: number; at: number; last: number } | null>(null);
  const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pull.current = { x: event.clientX, from: walk.current.at, at: event.timeStamp, last: event.clientX };
    walk.current.held = true;
    walk.current.speed = 0;
    walk.current.wake();
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pull.current;
    if (!p) return;
    const across = Math.min(620, event.currentTarget.clientWidth * 0.92);
    const raw = p.from - (event.clientX - p.x) / across;
    // Past either end it gives a little, then stops.
    const at = raw < 0 ? raw * 0.18 : raw > 1 ? 1 + (raw - 1) * 0.18 : raw;
    const dt = Math.max(1, event.timeStamp - p.at) / 1000;
    walk.current.speed = walk.current.speed * 0.6 + (-(event.clientX - p.last) / across / dt) * 0.4;
    walk.current.at = at;
    Object.assign(p, { at: event.timeStamp, last: event.clientX });
  };
  const up = () => {
    if (!pull.current) return;
    pull.current = null;
    const w = walk.current;
    w.held = false;
    const ahead = w.at + Math.max(-1.6, Math.min(1.6, w.speed)) * 0.32;
    w.to = ahead < 0.24 ? 0 : ahead > 0.76 ? 1 : Math.max(0, Math.min(1, ahead));
    w.wake();
  };

  const good = plan.length > 0;
  const name = `${first.join('-')}-${second.join('-')}`.toLowerCase().slice(0, 100);
  const link = `${location.origin}/turnabout#t=${encodeURIComponent(text)}&a=${encodeURIComponent(other)}`;
  const same = (row: readonly string[]) => readable(row.join(' ')).sort().join(' ');
  const more = answer.text === text ? answer.rows.filter((row) => floorPlan(first, readable(row.join(' '))).length > 0).slice(0, 6) : [];

  return (
    <Room
      wide
      name="Turnabout"
      lead="These letters are solid, and none of them moves. Walk a quarter of the way around and they say something else."
    >
      <div className="relative mx-auto mt-6 max-w-6xl">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Solid letters that read ${text} from the front and ${other} from the right`}
          className={`block h-[min(56svh,94vw)] w-full cursor-grab touch-pan-y select-none active:cursor-grabbing sm:h-[min(60svh,620px)] ${good ? '' : 'opacity-25'}`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
      </div>
      <div className="mx-auto max-w-6xl px-6">
        <label className="block">
          <span className="sr-only">Where you stand, from the front to the right</span>
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(Math.max(0, Math.min(1, turn)) * 1000)}
            onChange={(event) => go(Number(event.target.value) / 1000)}
            className="turn-range w-full"
          />
        </label>
        <div className="mt-1 grid grid-cols-2 gap-4">
          <button type="button" onClick={() => go(0)} className="min-h-11 text-left">
            <span className="block text-[11px] font-medium tracking-[0.08em] text-ink-faint uppercase">From the front</span>
            <span className={`font-display text-lg/snug sm:text-xl ${turn < 0.5 ? 'text-accent' : 'text-ink-soft'}`}>{text}</span>
          </button>
          <button type="button" onClick={() => go(1)} className="min-h-11 text-right">
            <span className="block text-[11px] font-medium tracking-[0.08em] text-ink-faint uppercase">From the right</span>
            <span className={`font-display text-lg/snug sm:text-xl ${turn >= 0.5 ? 'text-accent' : 'text-ink-soft'}`}>{other}</span>
          </button>
        </div>
        {broken && <p className="mt-4 text-sm text-accent">This browser can’t draw the letters: they need WebGL 2.</p>}

        <div className="mt-10 grid gap-6 sm:grid-cols-2 sm:gap-10">
          <TextLine label="Text" value={text} onChange={(value) => setTexts([value, other])} size="text-2xl/[1.4]" />
          <TextLine label="An anagram of it" value={other} onChange={(value) => setTexts([text, value])} size="text-2xl/[1.4]" />
        </div>
        <p className="mt-3 min-h-5 text-sm text-ink-soft" aria-live="polite">
          {good
            ? `${plan.length} letters, each one block, used once.`
            : off.over || off.short
              ? [off.over && `The anagram is missing ${spell(off.over)}.`, off.short && `It has ${spell(off.short)} left over.`].filter(Boolean).join(' ')
              : 'Type a text and an anagram of it.'}
        </p>
        {more.length > 0 && (
          <Choices label="Others that read well">
            {more.filter((row) => same(row) !== [...second].sort().join(' ')).map((row) => (
              <Chip key={row.join(' ')} onClick={() => setTexts([text, row.join(' ')])}>
                {row.join(' ')}
              </Chip>
            ))}
          </Choices>
        )}
        <Choices label="Old favorites">
          {CLASSICS.map((pair) => (
            <Chip key={pair[0]} on={pair[0] === text && pair[1] === other} onClick={() => choose(pair)}>
              {pair[0]}
            </Chip>
          ))}
        </Choices>

        <div className="mt-8 grid grid-cols-2 gap-2 sm:flex">
          <Press main disabled={!good} onClick={() => void copy('link', link)}>
            {copied === 'link' ? 'Copied' : 'Copy link'}
          </Press>
          <Press disabled={!good} onClick={() => void handOver(stl(plan), `${name}.stl`)}>
            File for a 3D printer
          </Press>
        </div>
        <p className="mt-4 max-w-prose text-sm text-ink-faint">
          Each letter is cut through its block twice, once from the front and once from the right. How far a block stands to
          the right is its place in the first text; how far back it stands is its place in the second. That works only when
          both texts use the same letters. The printer’s file is an STL, 160 mm on its longer side.
        </p>
      </div>
    </Room>
  );
}

const MULTI = { maxWords: 4 } as const;

function Choices({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-6">
      <p className="text-[11px] font-medium tracking-[0.08em] text-ink-faint uppercase">{label}</p>
      <div className="mt-2 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Chip({ children, onClick, on = false }: { children: React.ReactNode; onClick: () => void; on?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`font-display min-h-11 rounded-[3px] border px-3 py-1.5 text-base transition-colors duration-150 ${on ? 'border-accent bg-accent-wash text-accent' : 'border-rule bg-surface text-ink-soft hover:border-rule-strong hover:text-ink'}`}
    >
      {children}
    </button>
  );
}
