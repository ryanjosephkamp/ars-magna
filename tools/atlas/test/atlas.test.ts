import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadMagna } from '@ars-magna/engine/core';
import { DICT_DIR, fileFetch } from '@ars-magna/engine/files';
import { beforeAll, describe, expect, it } from 'vitest';

import { Atlas, clueOf, isMoved } from '../src/atlas.ts';
import { lettersOf, spelledOf, type Entry } from '../src/entries.ts';
import { Meanings } from '../src/meanings.ts';
import { Trie } from '../src/pairs.ts';
import { ROOT } from '../src/sources.ts';

const entry = (text: string, checked = !/[^a-z]/.test(text)): Entry => {
  const spelled = spelledOf(text);
  return { entry: text, spelled, letters: lettersOf(spelled), words: text.split(' ').length, lists: ['wordnet', 'scowl'], scowl: 10, books: true, known: checked, checked, name: false };
};

const TEXTS = ['dormitory', 'dirty', 'room', 'a', 'at', 'eat', 'tea', 'team', 'mate', 'meat', 'steam', 'mates', 'angered', 'enraged', 'theater', 'theatre', 'steamboat', 'boat', 'café', 'face', 'cafe', 'conveyor belt', 'belt conveyor', "devil's ears", 'drive sales', 'home birthing', 'homebirthing'];

describe('the atlas', () => {
  let atlas: Atlas;
  let meanings: Meanings;
  beforeAll(async () => {
    const { engine } = await loadMagna('/dict', fileFetch(DICT_DIR, '/dict/'), await readFile(resolve(ROOT, 'packages/engine/src/magna.wasm')));
    atlas = new Atlas(TEXTS.map((t) => entry(t)), engine);
    meanings = await Meanings.read();
  });
  const at = (word: string) => atlas.words.find((w) => w.word === word)!;

  it('splits a word into every pair of others, each once, in the order that reads better', () => {
    const said = (word: string) => atlas.phrases(at(word).set).map((p) => `${atlas.words[p.first]!.word} ${atlas.words[p.second]!.word}`);
    expect(said('dormitory')).toEqual(['dirty room']);
    expect(said('steamboat').sort()).toEqual(['boat mates', 'steam boat']);
    expect(said('a')).toEqual([]);
  });

  it('leaves out of the families what only looks like an anagram', () => {
    const families = atlas.families().map((f) => f.entries.map((e) => e.entry).sort());
    expect(families).toContainEqual(["devil's ears", 'drive sales']);
    expect(families).toContainEqual(['cafe', 'café', 'face']);
    expect(families.flat()).not.toContain('conveyor belt');
    expect(families.flat()).not.toContain('homebirthing');
  });

  it('adds one letter at a time', () => {
    const steps = [...atlas.steps()].map((s) => `${atlas.sets[s.from]}+${s.letter}=${atlas.sets[s.to]}`);
    expect(steps.sort()).toEqual(['a+t=at', 'aemt+s=aemst', 'aet+m=aemt', 'at+e=aet']);
  });

  it('knows anagrams that have to do with each other from ones spelled two ways', () => {
    const kin = atlas.kin(meanings);
    expect(kin.find((k) => k.a === 'angered')).toMatchObject({ b: 'enraged', relation: 'same-sense', spelling: false });
    expect(kin.find((k) => k.a === 'theater')).toMatchObject({ b: 'theatre', spelling: true });
    expect(clueOf(meanings, 'dormitory', ['dirty', 'room'])).toBe('room');
    expect(clueOf(meanings, 'steamboat', ['steam', 'boat'])).toBeNull();
    expect(isMoved('angered', 'enraged')).toBe(false);
  });

  it('counts the anagrams of any length as the site does', () => {
    expect(atlas.all('dormitory')).toBe(50n);
  });
});

describe('the tree', () => {
  it('finds the same pairs as trying them all', () => {
    const sets = [...new Set(['a', 'ab', 'abc', 'b', 'c', 'bc', 'ac', 'aab', 'aabbc', 'aa', 'bbc', 'abbc', 'abcabc'].map(lettersOf))];
    const trie = new Trie(sets);
    for (const letters of [...sets, 'aabbcc', 'xyz']) {
      const want = sets.flatMap((a, i) => sets.slice(i).flatMap((b, k) => (lettersOf(a + b) === letters ? [`${i},${i + k}`] : [])));
      expect(trie.splits(letters).map(String).sort()).toEqual(want.sort());
    }
  });
});
