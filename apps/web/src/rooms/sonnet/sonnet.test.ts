import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileFetch, DICT_DIR, REPO_ROOT } from '@ars-magna/engine/files';
import { loadMagna } from '@ars-magna/engine/core';
import { beforeAll, describe, expect, it } from 'vitest';

import { beatsOf, lettersOf, readSounds, Title, Verse, type Line, type Sounds } from './lines.ts';
import { places } from './Moving.tsx';
import { pairUp, SCHEMES, stanzas } from './poem.ts';

const sorted = (text: string) => [...lettersOf(text)].sort().join('');
let verse: Verse;
let sounds: Sounds;
let stressOf: Map<string, string>;

beforeAll(async () => {
  const wasm = await readFile(resolve(REPO_ROOT, 'packages/engine/src/magna.wasm'));
  const { engine } = await loadMagna('/dict', fileFetch(DICT_DIR, '/dict/'), wasm);
  const { sound } = JSON.parse(await readFile(resolve(DICT_DIR, 'sound.json'), 'utf8')) as { sound: { name: string } };
  sounds = readSounds(new Uint8Array(await readFile(resolve(DICT_DIR, sound.name))));
  verse = new Verse(engine, sounds);
  stressOf = new Map();
  for (let i = 0; i < sounds.beat.length; i++) if (sounds.beat[i]) stressOf.set(engine.word(engine.book.alpha[i]!), sounds.stress[sounds.beat[i]!]!);
}, 30_000);

describe('a sonnet out of a title', () => {
  it.each(['The winter of our discontent', 'Alexander Graham Bell'])('writes %s in its own letters, on the beat, in rhyme', (text) => {
    const title = new Title(verse.given(text));
    const rhymes = title.rhymes().slice(0, 16);
    const onset = new Map(rhymes.flat().map((e) => [e.word, e.onset]));
    const found = new Map<number, Map<string, readonly Line[]>>();
    for (const list of rhymes) {
      for (const { word, rhyme } of list.slice(0, 3)) {
        const lines = title.lines(word, 6, 90);
        for (const line of lines) {
          expect(sorted(line.words.join(' '))).toBe(sorted(text));
          expect(line.words.at(-1)).toBe(word);
          const beats = line.words.map((w) => stressOf.get(w)!);
          expect(beats.join('').length).toBe(beatsOf(lettersOf(text).length));
          // A word of more than one syllable has its main stress on a strong beat, always.
          let at = 0;
          for (const says of beats) {
            if (says.length > 1) expect((at + says.indexOf('1')) % 2).toBe(1);
            at += says.length;
          }
        }
        if (lines.length > 0) found.set(rhyme, (found.get(rhyme) ?? new Map<string, readonly Line[]>()).set(word, lines));
      }
    }
    const pairs = pairUp(found, 7, (a, b) => onset.get(a) !== onset.get(b));
    expect(pairs).toHaveLength(7);
    for (const [a, b] of pairs) {
      expect(a.rhyme).toBe(b.rhyme);
      expect(a.words.at(-1)).not.toBe(b.words.at(-1));
    }
    const poem = stanzas(pairs);
    expect(poem.map((s) => s.length)).toEqual([4, 4, 4, 2]);
    expect(new Set(poem.flat().map((l) => l.words.join(' '))).size).toBe(14);
    const scheme = SCHEMES[7]!.replaceAll(' ', '');
    const flat = poem.flat();
    for (let i = 0; i < 14; i++) for (let j = 0; j < 14; j++) if (scheme[i] === scheme[j]) expect(flat[i]!.rhyme).toBe(flat[j]!.rhyme);
  });

  it('gives every letter of a line one letter of the title', () => {
    const home = places('dormitory', 'dirtyroom');
    expect([...home].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    [...'dirtyroom'].forEach((c, i) => expect('dormitory'[home[i]!]).toBe(c));
  });

  it('has nothing to say in letters that make no words', () => {
    expect(new Title(verse.given('zzzzzzzzzzzzzz')).rhymes()).toEqual([]);
  });
});
