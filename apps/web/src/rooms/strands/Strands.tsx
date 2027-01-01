import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { foldWords, formatCount, normalizeLetters } from '@ars-magna/engine';

import { useCopy } from '../../lib/useCopy.ts';
import { buildHref } from '../../lib/urlState.ts';
import { Press, Room, TextLine } from '../Room.tsx';
import { handOver } from '../save.ts';
import { useAnagrams, useClient } from '../useClient.ts';
import { INKS } from './inks.ts';
import { inks, Pen } from './pen.ts';
import { picture } from './picture.ts';
import { Sound } from './sound.ts';
import { INNER, Weave } from './weave.ts';

const START = 'the meaning of life';
/** Longer texts would need letters too small to follow. */
const MOST_LETTERS = 60;
const QUIET = 'ars-magna:strands-quiet';
/** Seconds between a line's notes, and the breath between its words. */
const [NOTE, BREATH] = [0.135, 0.11];

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The text and the line in the address: `#t=listen&a=silent`. */
function fromAddress(): { text: string; line: string } {
  const params = new URLSearchParams(location.hash.slice(1));
  return { text: params.get('t') ?? START, line: params.get('a') ?? '' };
}

const plain = (text: string): string[] => foldWords(text).map((w) => w.replace(/[^a-z]/g, '')).filter(Boolean);
const sorted = (words: readonly string[]) => [...normalizeLetters(words.join(''))].sort().join('');

export function Strands() {
  const [{ text, line: asked }, setAsked] = useState(fromAddress);
  const { client, failed } = useClient();
  const [more, setMore] = useState(40);
  const answer = useAnagrams(client, text, more);
  const words = useMemo(() => plain(text), [text]);
  const letters = words.join('').length;
  const tooLong = letters > MOST_LETTERS;

  /** The line the address names comes first; the rest as the engine ranks them. */
  const lines = useMemo(() => {
    if (tooLong) return [];
    const named = plain(asked);
    const first = named.length > 0 && sorted(named) === sorted(words) ? [named] : [];
    const rows = answer.text === text ? answer.rows : [];
    const key = first.length ? [...named].sort().join(' ') : '';
    return [...first, ...rows.filter((row) => [...row].sort().join(' ') !== key)].filter((row) => sorted(row) === sorted(words));
  }, [answer, text, asked, words, tooLong]);

  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<{ weave: Weave; pen: Pen; sound: Sound; wake: () => void } | null>(null);
  const [broken, setBroken] = useState(false);
  const [place, setPlace] = useState({ first: 100, pitch: 60, bottom: 400, size: 20, rows: 1 });
  const [lit, setLit] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState(() => {
    try {
      return localStorage.getItem(QUIET) !== '1';
    } catch {
      return true;
    }
  });
  const { copied, copy } = useCopy();
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const measure = useCallback(() => {
    const e = engine.current;
    if (!e) return;
    const { first, pitch, bottom, size, fit } = e.weave;
    setPlace({ first, pitch: pitch * (fit.size / size), bottom, size: fit.size, rows: fit.rows });
  }, []);

  // The drawing: one loop, awake only while something moves.
  useEffect(() => {
    const [box, page] = [stage.current, canvas.current];
    if (!box || !page) return;
    let pen: Pen;
    try {
      pen = new Pen(page);
    } catch {
      setBroken(true);
      return;
    }
    const weave = new Weave(inks(INKS));
    let frame = 0;
    let was = 0;
    let shownAt = NaN;
    const draw = (now: number) => {
      frame = 0;
      const dt = Math.min(0.05, was ? (now - was) / 1000 : 1 / 60);
      was = now;
      const at = page.getBoundingClientRect().top - box.getBoundingClientRect().top;
      const tall = page.clientHeight;
      if (calm()) weave.rest();
      const busy = weave.step(dt, at - 80, at + tall + 80);
      pen.draw(weave.data, weave.fill(), at);
      if (busy || at !== shownAt) wake();
      else was = 0;
      shownAt = at;
    };
    const wake = () => {
      frame ||= requestAnimationFrame(draw);
    };
    const fit = () => {
      const width = box.clientWidth;
      const inner = Math.min(width - 40, 1080);
      pen.size(width, page.clientHeight, Math.min(4, devicePixelRatio || 1));
      const most = width < 600 ? 34 : 46;
      weave.room({ left: (width - inner) / 2, width: inner, most, least: width < 600 ? 13.5 : 17, first: 48 });
      measure();
      wake();
    };
    engine.current = { weave, pen, sound: new Sound(), wake };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    const lost = (event: Event) => event.preventDefault();
    const back = () => {
      pen.make();
      wake();
    };
    page.addEventListener('webglcontextlost', lost);
    page.addEventListener('webglcontextrestored', back);
    addEventListener('scroll', wake, { passive: true });
    return () => {
      engine.current?.sound.stop();
      engine.current = null;
      cancelAnimationFrame(frame);
      watch.disconnect();
      removeEventListener('scroll', wake);
      page.removeEventListener('webglcontextlost', lost);
      page.removeEventListener('webglcontextrestored', back);
    };
  }, [measure]);

  const hush = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setPlaying(false);
  }, []);

  useEffect(() => {
    hush();
    setLit(-1);
    setMore(40);
    const hash = `#t=${encodeURIComponent(text)}${asked ? `&a=${encodeURIComponent(asked)}` : ''}`;
    if (location.hash || text !== START) history.replaceState(null, '', hash);
  }, [text, asked, hush]);

  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    e.weave.show(tooLong ? [] : words, lines);
    measure();
    e.wake();
  }, [words, lines, tooLong, measure]);

  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    e.weave.lit = lit;
    e.weave.stir(700);
    e.wake();
  }, [lit]);

  const ready = useCallback(() => {
    const e = engine.current;
    if (e && sound) e.sound.start();
    return e;
  }, [sound]);

  /** Plays a line: its letters' notes, in the order it is read. */
  const play = useCallback(
    (line: number, from = 0): number => {
      const e = ready();
      if (!e) return 0;
      const row = line === 0 ? words : (lines[line - 1] ?? []);
      const ends = new Set<number>();
      row.reduce((n, w) => (ends.add(n + w.replace(/[^a-z]/g, '').length), n + w.replace(/[^a-z]/g, '').length), 0);
      let at = from;
      const width = stage.current?.clientWidth ?? 1;
      e.weave.order(line).forEach((strand, i) => {
        if (i && ends.has(i)) at += BREATH;
        const s = e.weave.strands[strand]!;
        const pan = Math.max(-0.7, Math.min(0.7, (s.to[line]! / width) * 1.4 - 0.7));
        const when = at;
        timers.current.push(
          setTimeout(() => {
            e.sound.pluck(s.k, 0.62, 0, pan);
            e.weave.touch(strand, line);
            e.wake();
          }, when * 1000),
        );
        at += NOTE;
      });
      return at;
    },
    [ready, words, lines],
  );

  const pick = (line: number) => {
    hush();
    setLit(line);
    play(line);
  };

  /** Plays down the page, a line at a time, keeping the line in sight. */
  const playAll = () => {
    if (playing) {
      hush();
      setLit(-1);
      return;
    }
    hush();
    setPlaying(true);
    let at = 0.15;
    const count = Math.min(lines.length, 24);
    for (let line = 0; line <= count; line++) {
      timers.current.push(
        setTimeout(() => {
          setLit(line);
          const box = stage.current?.getBoundingClientRect();
          if (!box) return;
          const y = box.top + place.first + line * place.pitch;
          if (y > innerHeight * 0.62 || y < 90) scrollTo({ top: scrollY + y - innerHeight * 0.4, behavior: calm() ? 'auto' : 'smooth' });
        }, at * 1000),
      );
      at = play(line, at) + 0.32;
    }
    timers.current.push(
      setTimeout(() => {
        setPlaying(false);
        setLit(-1);
      }, at * 1000),
    );
  };

  // A hand drawn across the strands sounds them. Down the page still scrolls.
  const hand = useRef<{ x: number; at: number } | null>(null);
  const move = (event: React.PointerEvent) => {
    const e = engine.current;
    const box = stage.current?.getBoundingClientRect();
    if (!e || !box) return;
    const x = event.clientX - box.left;
    const was = hand.current;
    hand.current = { x, at: event.timeStamp };
    if (!was || event.timeStamp - was.at > 120) return;
    if (event.pointerType !== 'mouse' || event.buttons) ready();
    const speed = Math.min(1, Math.abs(x - was.x) / 26);
    e.weave.brush(was.x, x, event.clientY - box.top, 0.25 + speed * 0.75, (k, at, how) => e.sound.pluck(k, 0.16 + how * 0.4, 0, (at / box.width) * 1.4 - 0.7));
    e.wake();
  };

  const row = lit === 0 ? words : lit > 0 ? (lines[lit - 1] ?? null) : null;
  const phrase = row?.join(' ') ?? '';
  const link = `${location.origin}/strands#t=${encodeURIComponent(text)}&a=${encodeURIComponent(phrase)}`;
  const count = answer.text === text ? answer.total : null;

  return (
    <Room
      wide
      name="Strands"
      lead="Every letter of your text is one strand. It writes its letter in each line, then crosses to where the next line needs it. Press a line to hear it; draw a finger across to pluck."
    >
      <div className="mx-auto max-w-6xl px-6 pt-8">
        <TextLine label="Text" value={text} onChange={(value) => setAsked({ text: value, line: '' })} />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Press onClick={playAll} main disabled={lines.length === 0}>
            {playing ? 'Stop' : 'Play down the page'}
          </Press>
          <Press
            pressed={sound}
            onClick={() => {
              const on = !sound;
              setSound(on);
              try {
                localStorage.setItem(QUIET, on ? '0' : '1');
              } catch {
                // The choice lasts as long as the page.
              }
              if (on) engine.current?.sound.start();
              else engine.current?.sound.stop();
            }}
          >
            Sound {sound ? 'on' : 'off'}
          </Press>
          <p className="ml-1 text-sm text-ink-faint" aria-live="polite">
            {failed
              ? 'The words did not load. Reload to try again.'
              : broken
                ? 'This browser can’t draw the strands: they need WebGL 2.'
                : tooLong
                  ? `${letters} letters is too many to follow. Try ${MOST_LETTERS} or fewer.`
                  : count === null
                    ? letters > 0
                      ? 'Counting…'
                      : ''
                    : `${formatCount(count)} ${count === '1' ? 'anagram' : 'anagrams'}`}
          </p>
        </div>
      </div>
      <div
        ref={stage}
        className="relative mt-4 touch-pan-y select-none"
        style={{ height: Math.max(place.bottom, 320) }}
        onPointerMove={move}
        onPointerDown={(event) => (hand.current = { x: event.clientX - event.currentTarget.getBoundingClientRect().left, at: event.timeStamp })}
        onPointerLeave={() => (hand.current = null)}
      >
        <canvas ref={canvas} aria-hidden className="sticky top-0 block h-lvh w-full" style={{ maxHeight: Math.max(place.bottom, 320) }} />
        <ol aria-label="The text and its anagrams, best first" className="absolute inset-0">
          {(letters && !tooLong ? [words, ...lines] : []).map((line, r) => (
            <li
              key={r}
              className="absolute inset-x-0"
              style={{ top: place.first + r * place.pitch - place.size * 1.95, height: place.size * (2.7 + (place.rows - 1) * INNER) }}
            >
              <button
                type="button"
                onClick={() => (lit === r && !playing ? setLit(-1) : pick(r))}
                aria-pressed={lit === r}
                className="block h-full w-full cursor-pointer text-transparent outline-offset-[-4px]"
              >
                {line.join(' ')}
              </button>
            </li>
          ))}
        </ol>
      </div>
      {count !== null && lines.length >= more && more < 400 && (
        <div className="px-6 pt-2 text-center">
          <Press onClick={() => setMore(more + 80)}>More lines</Press>
        </div>
      )}
      {row && !playing && (
        <section
          aria-label="This line"
          className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-surface px-6 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:right-auto sm:left-1/2 sm:w-[34rem] sm:-translate-x-1/2 sm:rounded-t-md sm:border-x"
        >
          <div className="flex items-start gap-3">
            <p className="font-display flex-1 text-2xl leading-snug text-ink">{phrase}</p>
            <button type="button" onClick={() => setLit(-1)} aria-label="Close" className="-mt-2 -mr-3 grid size-11 place-items-center text-ink-faint hover:text-ink">
              <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
            <Press main className="col-span-2 sm:col-span-1" onClick={() => pick(lit)}>
              Play
            </Press>
            <Press onClick={() => void copy('line', phrase)}>{copied === 'line' ? 'Copied' : 'Copy'}</Press>
            <Press onClick={() => void copy('link', link)}>{copied === 'link' ? 'Copied' : 'Link'}</Press>
            <Press
              onClick={() => {
                void picture(words, row).then((blob) => blob && handOver(blob, `${words.join('-')}-${row.join('-')}.png`.slice(0, 120)));
              }}
            >
              Picture
            </Press>
            <a
              href={buildHref(text, phrase)}
              className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-rule bg-surface px-4 py-2 text-sm text-ink-soft hover:border-rule-strong hover:text-ink"
            >
              Build
            </a>
          </div>
        </section>
      )}
    </Room>
  );
}
