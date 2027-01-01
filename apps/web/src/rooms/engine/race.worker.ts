/// <reference lib="webworker" />
import { Lister, Orders, type Runner } from './race.ts';

export type Run = { readonly how: 'orders' | 'words'; readonly letters: string; readonly words: readonly string[] };
export type Heard = { readonly done: number; readonly ms: number; readonly over: boolean };

self.onmessage = ({ data }: MessageEvent<Run>) => {
  const started = performance.now();
  const runner: Runner = data.how === 'orders' ? new Orders(data.letters, data.words) : new Lister(data.letters, data.words);
  const slice = () => {
    const until = performance.now() + 60;
    let over = false;
    while (!over && performance.now() < until) over = runner.run(2000);
    self.postMessage({ done: runner.done, ms: performance.now() - started, over } satisfies Heard);
    if (!over) setTimeout(slice, 0);
  };
  slice();
};
