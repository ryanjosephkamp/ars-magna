/** The strings the atlas is about, and the letters each one has. */
import { foldChar } from '@ars-magna/engine/fold';
import { parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';

import { SOURCES, source } from './sources.ts';

/** The open lists, in the order their column names them. */
export const LISTS = ['wordnet', 'wiktionary_english', 'hunspell_en_US', 'hunspell_en_CA', 'hunspell_en_AU', 'scowl'] as const;

export type Entry = {
  readonly entry: string;
  /** Its letters as they stand, folded to a–z: spaces, marks, and accents gone. */
  readonly spelled: string;
  /** The same letters in the order of the alphabet: two entries with the same key are anagrams. */
  readonly letters: string;
  readonly words: number;
  readonly lists: readonly string[];
  readonly scowl: number | null;
  readonly books: boolean | null;
  /** The site's search knows it. */
  readonly known: boolean;
  /** One plain word that at least two of the lists have and the site knows. */
  readonly checked: boolean;
  /** Names, as Wiktionary's headings and WordNet's capitals mark them; null on one word, which is not marked. */
  readonly name: boolean | null;
};

export const spelledOf = (entry: string): string => [...entry].map(foldChar).join('');
export const lettersOf = (spelled: string): string => [...spelled].sort().join('');

type Row = {
  word: string;
  token_count: number;
  listed_by: string;
  list_count: number;
  scowl_size: number | null;
  gb_type: boolean | null;
  wn_instance: boolean | null;
  wn_capitalized: boolean | null;
  wk_proper_noun: boolean | null;
};

const PLAIN = /^[a-z]+$/;
/** The one-letter words. Lists of words have the other letters too, as the names of letters. */
const ALONE = new Set(['a', 'i', 'o']);

export async function readEntries(): Promise<Entry[]> {
  const known = new Set((await source(SOURCES.vocabulary)).toString('utf8').split('\n').filter(Boolean));
  const bytes = await source(SOURCES.lists);
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const rows = (await parquetReadObjects({
    file,
    compressors,
    columns: ['word', 'token_count', 'listed_by', 'list_count', 'scowl_size', 'gb_type', 'wn_instance', 'wn_capitalized', 'wk_proper_noun'],
  })) as Row[];
  const entries: Entry[] = [];
  for (const row of rows) {
    const spelled = spelledOf(row.word);
    // A digit or a stray sign would make a claim about letters untrue.
    if (!spelled || !/^[\p{L}\p{M} '’.\-]+$/u.test(row.word)) continue;
    const one = row.token_count === 1;
    const plain = PLAIN.test(row.word);
    entries.push({
      entry: row.word,
      spelled,
      letters: lettersOf(spelled),
      words: row.token_count,
      lists: row.listed_by.split(';'),
      scowl: one && row.scowl_size !== null && row.scowl_size > 0 ? row.scowl_size : null,
      books: row.gb_type,
      known: plain && known.has(row.word),
      checked: one && plain && row.list_count >= 2 && known.has(row.word) && (row.word.length > 1 || ALONE.has(row.word)),
      name: one ? null : !!(row.wn_instance || row.wn_capitalized || row.wk_proper_noun),
    });
  }
  return entries.sort((a, b) => (a.entry < b.entry ? -1 : 1));
}
