/**
 * The atlas as the site's own page reads it: the words, the families, and the pairs, small enough for a phone.
 *
 *   words     "ARSMATLS", u32 count, u32 length of the text, the words A to Z one per line, then a byte for each: a bit
 *             for each open list that has it, in the lists' order.
 *   families  one line for each set of letters, its entries apart by tabs; a name starts with a caret.
 *   clues     one line for each: a word, the two words it turns into, and which of the two has to do with it, 1 or 2.
 *   pairs     for each set of letters the words have, shortest first and then A to Z: how many pairs make it up, then the
 *             lower set of each pair, as steps from the last. The other set of a pair is whatever letters are left.
 *             All numbers are seven bits to a byte, the last with its high bit clear.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

import type { Atlas, Family, Kin } from './atlas.ts';
import { LISTS } from './entries.ts';
import { ROOT } from './sources.ts';

const FOLDER = resolve(ROOT, 'apps/web/public/atlas-data');

function wordsFile(atlas: Atlas): Buffer {
  const text = Buffer.from(atlas.words.map((w) => w.word).join('\n'));
  const head = Buffer.alloc(16);
  head.write('ARSMATLS');
  head.writeUInt32LE(atlas.words.length, 8);
  head.writeUInt32LE(text.length, 12);
  return Buffer.concat([head, text, Buffer.from(atlas.words.map((w) => LISTS.reduce((bits, list, i) => bits | (w.entry.lists.includes(list) ? 1 << i : 0), 0)))]);
}

const familiesFile = (families: readonly Family[]): Buffer =>
  Buffer.from(families.map((f) => f.entries.map((e) => (e.name ? '^' : '') + e.entry).join('\t')).join('\n'));

function pairsFile(atlas: Atlas): Buffer {
  const out: number[] = [];
  const put = (n: number) => {
    while (n > 127) {
      out.push((n & 127) | 128);
      n >>>= 7;
    }
    out.push(n);
  };
  for (const pairs of atlas.splits) {
    put(pairs.length);
    let last = 0;
    for (const a of pairs.map(([x]) => x).sort((x, y) => x - y)) {
      put(a - last);
      last = a;
    }
  }
  return Buffer.from(out);
}

/** A two-word anagram that has to do with its word: the word, the two, and which of them it is. */
export type Clue = readonly [word: string, first: string, second: string, clue: string];

const cluesFile = (clues: readonly Clue[]): Buffer => Buffer.from(clues.map(([word, first, second, clue]) => `${word} ${first} ${second} ${clue === first ? 1 : 2}`).join('\n'));

export async function writeSite(atlas: Atlas, families: readonly Family[], kin: readonly Kin[], clues: readonly Clue[]): Promise<void> {
  await mkdir(FOLDER, { recursive: true });
  for (const name of await readdir(FOLDER)) if (/^(words|families|pairs|clues)\.[0-9a-f]{12}\.bin(\.br)?$/.test(name)) await rm(resolve(FOLDER, name));
  const files: Record<string, { name: string; bytes: number; brotliBytes: number }> = {};
  for (const [key, bytes] of [['words', wordsFile(atlas)], ['families', familiesFile(families)], ['pairs', pairsFile(atlas)], ['clues', cluesFile(clues)]] as const) {
    const name = `${key}.${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.bin`;
    const small = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length, [constants.BROTLI_PARAM_LGWIN]: 24 } });
    await writeFile(resolve(FOLDER, name), bytes);
    await writeFile(resolve(FOLDER, `${name}.br`), small);
    files[key] = { name, bytes: bytes.length, brotliBytes: small.length };
  }
  const told = kin.map((k) => [k.a, k.b, k.relation, k.spelling ? 'spelling' : k.root ? 'root' : '', k.gloss]);
  await writeFile(resolve(FOLDER, 'manifest.json'), `${JSON.stringify({ schemaVersion: 1, files, kin: told })}\n`);
  console.log('site files:', Object.values(files).map((f) => `${f.name} ${f.bytes} (${f.brotliBytes})`).join(', '));
}
