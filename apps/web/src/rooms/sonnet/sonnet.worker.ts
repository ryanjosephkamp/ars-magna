/// <reference lib="webworker" />
import { fetchArtifact, fetchManifest, loadMagna } from '@ars-magna/engine/core';

import { readSounds, Title, Verse } from './lines.ts';
import type { Job, Reply } from './protocol.ts';

let verse: Promise<Verse> | null = null;
let title: Title | null = null;

const open = async (): Promise<Verse> => {
  const get = fetch.bind(self);
  const [{ engine }, sounds] = await Promise.all([
    loadMagna('/dict'),
    fetchManifest<{ sound: { name: string; bytes: number; brotliBytes: number } }>('/dict/sound.json', get).then(({ sound }) => fetchArtifact('/dict', sound, get)),
  ]);
  return new Verse(engine, readSounds(new Uint8Array(sounds)));
};

const post = (reply: Reply) => self.postMessage(reply);

self.onmessage = async ({ data: { id, job } }: MessageEvent<{ id: number; job: Job }>) => {
  try {
    if (job.k === 'title') {
      const given = (await (verse ??= open())).given(job.text);
      title = new Title(given);
      post({ id, read: { given, rhymes: title.rhymes() } });
    } else if (job.k === 'given') {
      title = new Title(job.given);
      post({ id, ok: true });
    } else {
      // The same seed gives the same lines.
      let x = job.seed;
      for (const c of job.ending) x = Math.imul(x ^ c.charCodeAt(0), 0x5bd1e995);
      const random = () => {
        x = (x + 0x6d2b79f5) | 0;
        let t = Math.imul(x ^ (x >>> 15), 1 | x);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      post({ id, lines: title?.lines(job.ending, job.most, job.width, job.noise, random) ?? [] });
    }
  } catch (error) {
    if (job.k === 'title') verse = null;
    post({ id, failed: error instanceof Error ? error.message : 'the page stopped writing' });
  }
};
