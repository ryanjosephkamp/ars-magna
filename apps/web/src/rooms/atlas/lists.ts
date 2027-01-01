/** The lists the atlas can make: what they ask for, how they read in SQL, and the questions worth starting from. */
import { ATLAS_DATASET } from '../../dataset.ts';
import type { Question, Spec, Table } from './protocol.ts';

export const PLAIN: Spec = { table: 'two', min: 7, max: 12, has: '', starts: '', ends: '', using: '', common: true, uncut: true, clue: false, alone: false, order: 'best' };

export const TABLES: readonly { readonly table: Table; readonly name: string }[] = [
  { table: 'two', name: 'Two words' },
  { table: 'one', name: 'One word' },
  { table: 'more', name: 'A letter more' },
  { table: 'words', name: 'Words' },
];

const FILES: Record<Table, string> = { two: 'two-words', one: 'words', more: 'one-letter-more', words: 'words' };

/** The query that makes the same list from the dataset, in DuckDB. */
export function sql(spec: Spec, root = `hf://datasets/${ATLAS_DATASET.name}/data`): string {
  const file = `'${root}/${FILES[spec.table]}.parquet'`;
  const clean = (text: string) => text.replace(/[^a-z]/g, '');
  const on = (word: string) => {
    const out = [`length(${word}) BETWEEN ${spec.min} AND ${spec.max}`];
    if (clean(spec.starts)) out.push(`starts_with(${word}, '${clean(spec.starts)}')`);
    if (clean(spec.ends)) out.push(`ends_with(${word}, '${clean(spec.ends)}')`);
    const has = [...clean(spec.has)];
    for (const c of new Set(has)) {
      const n = has.filter((x) => x === c).length;
      out.push(n === 1 ? `contains(${word}, '${c}')` : `length(${word}) - length(replace(${word}, '${c}', '')) >= ${n}`);
    }
    return out;
  };
  const make = (select: string, from: string, where: readonly string[], rest: string) => `SELECT ${select}\nFROM ${from}\nWHERE ${where.join('\n  AND ')}\n${rest}`;
  switch (spec.table) {
    case 'two': {
      const where = on('word');
      if (spec.common) where.push('common');
      if (spec.uncut) where.push('NOT cut');
      if (spec.clue) where.push('clue IS NOT NULL');
      const using = clean(spec.using);
      if (using) where.push(`'${using}' IN (first, second)`);
      return make('word, first, second, cost, clue', file, where, 'ORDER BY cost, word, first, second;');
    }
    case 'one': {
      const where = [...on('a.word'), 'a.word <> b.word', ...(spec.common ? ['a.common', 'b.common'] : [])];
      const order = spec.order === 'most' ? 'one_word_count DESC, a.word' : spec.order === 'longest' ? 'length(a.word) DESC, a.word' : 'a.word';
      return make("a.word, string_agg(b.word, ' ' ORDER BY b.word) AS one_word, count(*) AS one_word_count", `${file} a JOIN ${file} b USING (letters)`, where, `GROUP BY a.word\nORDER BY ${order};`);
    }
    case 'more': {
      const where = on('word');
      if (spec.common) where.push('common');
      if (spec.uncut) where.push('shuffled');
      return make('word, letter, result', file, where, `ORDER BY ${spec.order === 'longest' ? 'length(word) DESC, ' : ''}word, letter, result;`);
    }
    case 'words': {
      const where = on('word');
      if (spec.common) where.push('common');
      if (spec.alone) where.push('one_word_count = 0', 'two_word_count = 0');
      const order = spec.order === 'most' ? 'two_word_count DESC, word' : spec.order === 'longest' ? 'length DESC, word' : 'word';
      return make('word, length, one_word_count, two_word_count', file, where, `ORDER BY ${order};`);
    }
  }
}

export type Asked = { readonly id: string; readonly text: string; readonly note: string } & ({ readonly spec: Spec } | { readonly question: Question });

const ANY: Spec = { ...PLAIN, min: 1, max: 60, uncut: false };

export const QUESTIONS: readonly Asked[] = [
  { id: 'same', text: 'Which anagrams mean the same thing?', note: 'One word turns into another that WordNet gives the same definition, or uses to define it. Words that are only spelled two ways are left out.', question: 'kin' },
  { id: 'agree', text: 'Which words agree with their own anagram?', note: 'One of the two words is in the first word’s own definition, or the first word is in its.', spec: { ...ANY, clue: true, uncut: true } },
  { id: 'phrases', text: 'Which phrases turn into something else?', note: 'Every phrase and its partner are entries in a dictionary. Nobody made them up to match.', question: 'phrases' },
  { id: 'ladders', text: 'How far can one letter at a time go?', note: 'Add a letter, shuffle, and it is a word again. The longest ways up, in everyday words.', question: 'ladders' },
  { id: 'crowd', text: 'Which letters make the most words?', note: 'Everyday words with the most one-word anagrams.', spec: { ...ANY, table: 'one', order: 'most' } },
  { id: 'long', text: 'What are the longest one-word anagrams?', note: 'All the checked words, everyday or not. Many of the longest are one word spelled two ways.', spec: { ...ANY, table: 'one', common: false, order: 'longest' } },
  { id: 'rich', text: 'Which words turn into the most phrases?', note: 'Everyday words, by how many two-word anagrams they have.', spec: { ...ANY, table: 'words', order: 'most' } },
  { id: 'alone', text: 'Which words turn into nothing?', note: 'Everyday words with no one-word or two-word anagram, the longest first.', spec: { ...ANY, table: 'words', alone: true, order: 'longest' } },
];

export const WAYS: readonly (readonly [string, string])[] = [
  ['love', 'hate'],
  ['black', 'white'],
  ['work', 'play'],
  ['winter', 'summer'],
  ['wrong', 'right'],
  ['head', 'tail'],
];

/** A list as CSV, with the quotes it needs. */
export const csv = (columns: readonly string[], rows: readonly (readonly string[])[]): string =>
  [columns, ...rows].map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(',')).join('\n') + '\n';
