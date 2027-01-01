import { useEffect, useMemo } from 'react';

import type { Answer, Job, Reply } from './protocol.ts';

/** Asks the page's engine something. Each question has one answer. */
export type Ask = <K extends Job['k']>(job: Extract<Job, { k: K }>) => Promise<Extract<Answer, { k: K }>>;

let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, { then: (a: Answer) => void; fail: (e: Error) => void }>();

function open(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const who = waiting.get(data.id);
    waiting.delete(data.id);
    if ('failed' in data) who?.fail(new Error(data.failed));
    else who?.then(data.answer);
  };
  worker.onerror = () => {
    for (const who of waiting.values()) who.fail(new Error('the engine stopped'));
    waiting.clear();
    worker = null;
  };
  return worker;
}

export function useEngine(): Ask {
  useEffect(() => void open(), []);
  return useMemo(
    () => ((job: Job) => new Promise<Answer>((then, fail) => {
      const id = ++last;
      waiting.set(id, { then, fail });
      open().postMessage({ id, job });
    })) as Ask,
    [],
  );
}
