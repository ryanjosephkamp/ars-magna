/** Writes the dataset's card and notices beside its files, with the numbers the build found. */
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { ROOT, SOURCES } from './sources.ts';

export const REPO = 'ryanjosephkamp/ars-magna-atlas';

export type Facts = {
  readonly files: readonly { readonly config: string; readonly file: string; readonly rows: number; readonly bytes: number; readonly sha256: string }[];
  readonly lone: number;
  readonly commonTwo: number;
  readonly clues: number;
  readonly most: { readonly word: string; readonly n: string };
};

const SAYS: Record<string, string> = {
  'two-words': 'this word has the letters of these two words',
  words: 'a word, its one-word anagrams, and how many of each kind it has',
  families: 'these words and phrases all have the same letters',
  'one-letter-more': 'this word and this letter make that word',
  'same-meaning': 'these two anagrams have to do with each other',
  entries: 'a word or phrase, its letters, and who lists it',
};

const n = (x: number | bigint) => x.toLocaleString('en-US');

export async function card(facts: Facts, out: string): Promise<void> {
  const rows = (config: string) => facts.files.find((f) => f.config === config)!.rows;
  const values: Record<string, string> = {
    repo: REPO,
    words: n(rows('words')),
    entries: n(rows('entries')),
    clues: n(facts.clues),
    lone: n(facts.lone),
    commonTwo: n(facts.commonTwo),
    'most.word': facts.most.word,
    'most.n': n(BigInt(facts.most.n)),
    tables: Object.entries(SAYS).map(([config, says]) => `| \`${config}\` | ${n(rows(config))} | ${says} |`).join('\n'),
    files: facts.files.map((f) => `| \`${f.file}\` | ${n(f.bytes)} | \`${f.sha256}\` |`).join('\n'),
    lists: SOURCES.lists.revision.slice(0, 7),
    vocabulary: SOURCES.vocabulary.revision.slice(0, 7),
  };
  const template = await readFile(resolve(ROOT, 'tools/atlas/templates/card.md'), 'utf8');
  const text = template.replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`the card asks for ${key}, which the build does not have`);
    return value;
  });
  await writeFile(resolve(out, 'README.md'), text);
  await copyFile(resolve(ROOT, 'tools/atlas/templates/NOTICES.md'), resolve(out, 'NOTICES.md'));
}
