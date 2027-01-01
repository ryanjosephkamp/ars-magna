/// <reference lib="webworker" />
import { loadMagna } from '@ars-magna/engine/core';

import type { Job, Reply } from './protocol.ts';
import { Sealer } from './seal.ts';

const sealer = loadMagna('/dict').then(({ engine }) => new Sealer(engine));

/** The newest job of each kind; one that has been typed over since is not worth starting. */
const newest = { seal: 0, open: 0 };
let line: Promise<void> = Promise.resolve();

self.onmessage = ({ data: job }: MessageEvent<Job>) => {
  newest[job.k] = job.id;
  line = line.then(async () => {
    // Lets the messages that are waiting in, so the newest is known.
    await new Promise((next) => setTimeout(next));
    if (newest[job.k] !== job.id) return;
    let answer: Reply['answer'] = null;
    try {
      const s = await sealer;
      answer = job.k === 'seal' ? await s.seal(job.text, job.message, job.passphrase) : await s.open(job.text, job.passphrase);
    } catch {
      // Null says the words never arrived, or the engine stopped.
    }
    self.postMessage({ id: job.id, answer } satisfies Reply);
  });
};
