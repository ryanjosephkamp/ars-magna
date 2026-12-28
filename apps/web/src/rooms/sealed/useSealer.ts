import { useEffect, useRef, useState } from 'react';

import type { Job, Reply } from './protocol.ts';
import type { Opened, Refusal, Sealed } from './seal.ts';

let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, (answer: Reply['answer']) => void>();

function ask(job: Omit<Extract<Job, { k: 'seal' }>, 'id'> | Omit<Extract<Job, { k: 'open' }>, 'id'>, then: (answer: Reply['answer']) => void): () => void {
  if (!worker) {
    worker = new Worker(new URL('./sealed.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      waiting.get(data.id)?.(data.answer);
      waiting.delete(data.id);
    };
  }
  const id = ++last;
  waiting.set(id, then);
  worker.postMessage({ ...job, id });
  return () => waiting.delete(id);
}

/** What the engine last said, and whether it is at work on something newer. */
export type State<T> = { readonly answer: T | Refusal | null; readonly busy: boolean; readonly broken: boolean };

function useJob<T extends object>(make: () => Parameters<typeof ask>[0] | null, key: string, wait: number): State<T> {
  const [state, setState] = useState<State<T>>({ answer: null, busy: false, broken: false });
  const latest = useRef(make);
  latest.current = make;
  useEffect(() => {
    const job = latest.current();
    if (!job) {
      setState({ answer: null, busy: false, broken: false });
      return;
    }
    setState((was) => ({ ...was, busy: true }));
    let drop = () => {};
    const timer = setTimeout(() => {
      drop = ask(job, (answer) => setState({ answer: answer as T | Refusal | null, busy: false, broken: answer === null }));
    }, wait);
    return () => {
      clearTimeout(timer);
      drop();
    };
  }, [key, wait]);
  return state;
}

export const useSeal = (text: string, message: string, passphrase: string): State<Sealed> =>
  useJob<Sealed>(
    () => (text.trim() && message.trim() ? { k: 'seal', text, message, passphrase } : null),
    JSON.stringify([text, message, passphrase]),
    420,
  );

export const useOpen = (text: string, passphrase: string): State<Opened> =>
  useJob<Opened>(() => (text.trim() ? { k: 'open', text, passphrase } : null), JSON.stringify([text, passphrase]), 260);
