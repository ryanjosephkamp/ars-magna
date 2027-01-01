import { useEffect, useRef, useState } from 'react';

import type { Answers, Job, Reply } from './protocol.ts';

let worker: Worker | null = null;
let last = 0;
type Waiting = { then: (answer: Answers[keyof Answers]) => void; part?: ((part: number) => void) | undefined; failed: (why: string) => void };
const waiting = new Map<number, Waiting>();

export function ask<K extends Job['k']>(job: Extract<Job, { k: K }>, part?: (part: number) => void): Promise<Answers[K]> {
  if (!worker) {
    worker = new Worker(new URL('./atlas.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const w = waiting.get(data.id);
      if ('part' in data) {
        w?.part?.(data.part);
        return;
      }
      waiting.delete(data.id);
      if ('failed' in data) w?.failed(data.failed);
      else w?.then(data.answer);
    };
  }
  const id = ++last;
  worker.postMessage({ id, job });
  return new Promise((then, failed) => waiting.set(id, { then: then as Waiting['then'], part, failed: (why) => failed(new Error(why)) }));
}

export type State<T> = { readonly answer: T | null; readonly busy: boolean; readonly part: number; readonly failed: boolean };

/** The answer to a job, asked again a moment after it changes; the old answer stays up meanwhile. */
export function useAsk<K extends Job['k']>(job: Extract<Job, { k: K }> | null, wait = 0): State<Answers[K]> {
  const [state, setState] = useState<State<Answers[K]>>({ answer: null, busy: job !== null, part: 0, failed: false });
  const key = JSON.stringify(job);
  const latest = useRef(job);
  latest.current = job;
  useEffect(() => {
    const now = latest.current;
    if (!now) {
      setState({ answer: null, busy: false, part: 0, failed: false });
      return;
    }
    let live = true;
    setState((was) => ({ ...was, busy: true, part: 0 }));
    const timer = setTimeout(() => {
      ask(now, (part) => live && setState((was) => ({ ...was, part }))).then(
        (answer) => live && setState({ answer, busy: false, part: 1, failed: false }),
        () => live && setState({ answer: null, busy: false, part: 0, failed: true }),
      );
    }, wait);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, wait]);
  return state;
}
