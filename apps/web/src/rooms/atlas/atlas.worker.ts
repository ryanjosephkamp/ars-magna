/// <reference lib="webworker" />
import { fetchArtifact, fetchManifest, loadMagna } from '@ars-magna/engine/core';

import { AtlasData, type Files } from './data.ts';
import type { Answers, Job, List, Reply } from './protocol.ts';

type Manifest = { files: Record<'words' | 'families' | 'pairs' | 'clues', { name: string; bytes: number; brotliBytes: number }>; kin: Files['kin'] };

const load = (async () => {
  const get = fetch.bind(self);
  const [{ engine }, { files, kin }] = await Promise.all([loadMagna('/dict'), fetchManifest<Manifest>('/atlas-data/manifest.json', get)]);
  const [words, families, pairs, clues] = await Promise.all([files.words, files.families, files.pairs, files.clues].map((f) => fetchArtifact('/atlas-data', f, get)));
  return new AtlasData({ words: words!, families: families!, pairs: pairs!, clues: clues!, kin }, engine);
})();
// Told to whoever asks; until then a failure is nobody's.
load.catch(() => {});

/** The newest list asked for: an older one still being made stops. */
let newest = 0;
const post = (reply: Reply) => self.postMessage(reply);

self.onmessage = async ({ data: { id, job } }: MessageEvent<{ id: number; job: Job }>) => {
  if (job.k === 'compose') newest = id;
  try {
    const atlas = await load;
    let answer: Answers[keyof Answers];
    switch (job.k) {
      case 'open':
        answer = atlas.summary();
        break;
      case 'look':
        answer = atlas.look(job.text);
        break;
      case 'ask':
        answer = job.question === 'kin' ? atlas.kin() : job.question === 'phrases' ? atlas.phrases(400) : atlas.ladders(200);
        break;
      case 'connect':
        answer = atlas.connect(job.from, job.to);
        break;
      case 'compose': {
        const work = atlas.compose(job.spec, job.most);
        let step = work.next();
        let last = performance.now();
        while (!step.done) {
          if (performance.now() - last > 60) {
            post({ id, part: step.value });
            await new Promise((next) => setTimeout(next));
            if (newest !== id) return;
            last = performance.now();
          }
          step = work.next();
        }
        answer = step.value satisfies List;
        break;
      }
    }
    post({ id, answer });
  } catch (error) {
    post({ id, failed: error instanceof Error ? error.message : 'the atlas stopped' });
  }
};
