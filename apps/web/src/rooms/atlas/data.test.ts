import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadMagna } from '@ars-magna/engine/core';
import { DICT_DIR, REPO_ROOT, fileFetch } from '@ars-magna/engine/files';
import { beforeAll, describe, expect, it } from 'vitest';

import { AtlasData, isPutIn, type Files } from './data.ts';
import type { List, Spec } from './protocol.ts';

const ALL: Spec = { table: 'two', min: 1, max: 60, has: '', starts: '', ends: '', using: '', common: false, uncut: false, clue: false, alone: false, order: 'a-z' };
const run = (g: Generator<number, List>): List => {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
};

describe('the atlas in the page', () => {
  let atlas: AtlasData;
  beforeAll(async () => {
    const folder = resolve(REPO_ROOT, 'apps/web/public/atlas-data');
    const { files, kin } = JSON.parse(await readFile(resolve(folder, 'manifest.json'), 'utf8')) as { files: Record<string, { name: string }>; kin: Files['kin'] };
    const get = async (key: string) => new Uint8Array(await readFile(resolve(folder, files[key]!.name))).buffer as ArrayBuffer;
    const { engine } = await loadMagna('/dict', fileFetch(DICT_DIR, '/dict/'), await readFile(resolve(REPO_ROOT, 'packages/engine/src/magna.wasm')));
    atlas = new AtlasData({ words: await get('words'), families: await get('families'), pairs: await get('pairs'), clues: await get('clues'), kin }, engine);
  });

  it('has as many of everything as the dataset', () => {
    const { words, two, families } = atlas.summary();
    expect({ words, two, families }).toEqual({ words: 116_074, two: 4_712_824, families: 86_085 });
    expect(run(atlas.compose({ ...ALL, table: 'more' }, 10)).n).toBe(241_302);
    expect(run(atlas.compose({ ...ALL, table: 'words', alone: true }, 10)).n).toBe(5_220);
    expect(run(atlas.compose({ ...ALL, common: true }, 10)).n).toBe(635_139);
    expect(run(atlas.compose({ ...ALL, clue: true }, 10)).n).toBe(4_213);
  });

  it('looks up a word, a phrase, and a text nobody lists', () => {
    const word = atlas.look('Dormitory')!;
    expect(word.word).toBe('dormitory');
    expect(word.two[0]).toMatchObject({ first: 'dirty', second: 'room', clue: 'room' });
    expect(atlas.look('angered')!.same[0]).toMatchObject({ entry: 'enraged', kin: { relation: 'same-sense' } });
    expect(atlas.look('civil engineers')!.same.map((s) => s.entry)).toContain('receiving lines');
    const phrase = atlas.look('dirty room')!;
    expect(phrase.word).toBeNull();
    expect(phrase.two).toEqual(word.two.map((t) => ({ ...t, clue: null })));
    expect(atlas.look('moon starers')!.two.length).toBeGreaterThan(100);
    expect(atlas.look('...')).toBeNull();
  });

  it('finds a way from one word to another, a letter at a time', () => {
    const chain = atlas.connect('love', 'hate');
    if ('lost' in chain) throw new Error(chain.lost);
    expect(chain.words.at(0)).toBe('love');
    expect(chain.words.at(-1)).toBe('hate');
    const letters = (w: string) => [...w];
    chain.words.slice(1).forEach((w, i) => {
      const left = letters(w);
      const gone = letters(chain.words[i]!).filter((c) => (left.includes(c) ? (left.splice(left.indexOf(c), 1), false) : true));
      expect(Math.max(left.length, gone.length)).toBeLessThanOrEqual(1);
    });
    expect(atlas.connect('love', 'qqq')).toEqual({ lost: 'qqq' });
    // A word, but nothing is one letter away from it.
    expect(atlas.connect('love', 'zzz')).toMatchObject({ words: [] });
    expect(atlas.connect('mate', 'team')).toMatchObject({ words: ['mate', 'team'] });
  });

  it('filters', () => {
    const list = run(atlas.compose({ ...ALL, min: 9, max: 9, starts: 'd', using: 'room', common: true, order: 'best' }, 50));
    expect(list.rows[0]!.slice(0, 3)).toEqual(['dormitory', 'dirty', 'room']);
    expect(list.rows.every(([w, a, b]) => w!.length === 9 && w!.startsWith('d') && (a === 'room' || b === 'room'))).toBe(true);
    expect(isPutIn('cat', 'cart')).toBe(true);
    expect(isPutIn('cat', 'tact')).toBe(false);
  });
});
