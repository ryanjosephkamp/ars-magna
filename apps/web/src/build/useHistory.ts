import { useCallback, useEffect, useRef, useState } from 'react';

export type Pair = { readonly text: string; readonly anagram: string };
const same = (a: Pair, b: Pair) => a.text === b.text && a.anagram === b.anagram;

/** What the two boxes have held, so any change can be taken back: a pause in the typing makes a step. */
export function useHistory(now: Pair, put: (pair: Pair) => void) {
  const past = useRef<Pair[]>([]);
  const future = useRef<Pair[]>([]);
  const last = useRef<Pair>(now);
  const latest = useRef<Pair>(now);
  latest.current = now;
  const [, tell] = useState(0);

  const settle = useCallback(() => {
    if (same(last.current, latest.current)) return;
    past.current = [...past.current.slice(-199), last.current];
    future.current = [];
    last.current = latest.current;
    tell((n) => n + 1);
  }, []);
  useEffect(() => {
    const wait = setTimeout(settle, 700);
    return () => clearTimeout(wait);
  }, [now.text, now.anagram, settle]);

  const go = useCallback((from: React.RefObject<Pair[]>, to: React.RefObject<Pair[]>) => {
    settle();
    const pair = from.current.pop();
    if (!pair) return;
    to.current.push(last.current);
    last.current = pair;
    put(pair);
    tell((n) => n + 1);
  }, [put, settle]);
  return {
    undo: useCallback(() => go(past, future), [go]),
    redo: useCallback(() => go(future, past), [go]),
    canUndo: past.current.length > 0 || !same(last.current, now),
    canRedo: future.current.length > 0,
  };
}
