/**
 * `pnpm atlas:build` works out the atlas and writes it: the Parquet files, their card, and their notices into
 * `dataset-atlas/`, and the site's own small copy into `apps/web/public/atlas-data/`. The same sources give the same files.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadMagna } from '@ars-magna/engine/core';
import { DICT_DIR, fileFetch } from '@ars-magna/engine/files';

import { Atlas, clueOf } from './atlas.ts';
import { card } from './card.ts';
import { LISTS, readEntries } from './entries.ts';
import { Meanings } from './meanings.ts';
import { writeSite } from './site.ts';
import { ROOT, SOURCES } from './sources.ts';
import { parquet, type Column } from './table.ts';

export const OUT = resolve(ROOT, 'dataset-atlas');

const started = performance.now();
const say = (text: string) => console.log(`${((performance.now() - started) / 1000).toFixed(1).padStart(6)} s  ${text}`);

const wasm = await readFile(resolve(ROOT, 'packages/engine/src/magna.wasm'));
const { engine, manifest } = await loadMagna('/dict', fileFetch(DICT_DIR, '/dict/'), wasm);
const entries = await readEntries();
const atlas = new Atlas(entries, engine);
say(`${entries.length} entries, ${atlas.words.length} checked words, ${atlas.sets.length} sets of letters`);
const meanings = await Meanings.read();
const kin = atlas.kin(meanings);
const families = atlas.families();
const steps = [...atlas.steps()];
say(`${families.length} families, ${steps.length} steps, ${kin.length} meanings`);

const { words, sets, wordsOf } = atlas;
const about = {
  title: 'Ars Magna Atlas',
  license: 'CC BY-SA 4.0; see NOTICES.md beside this file',
  sources: Object.values(SOURCES).map((s) => `${s.repo}@${s.revision}`).join(' '),
  dictionary: `${manifest.source.repo}@${manifest.source.rev}`,
};

await rm(resolve(OUT, 'data'), { recursive: true, force: true });
await mkdir(resolve(OUT, 'data'), { recursive: true });
const files: { config: string; file: string; rows: number; bytes: number; sha256: string }[] = [];
async function table(config: string, columns: readonly Column[]): Promise<void> {
  const rows = columns[0]!.data.length;
  for (const c of columns) if (c.data.length !== rows) throw new Error(`${config}.${c.name} has ${c.data.length} rows, not ${rows}`);
  const bytes = parquet(columns, { ...about, config });
  const file = `data/${config}.parquet`;
  await writeFile(resolve(OUT, file), bytes);
  files.push({ config, file, rows, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  say(`${file}: ${rows} rows, ${bytes.length} bytes`);
}

/* ---- two words ---- */
const two = { word: [] as string[], first: [] as string[], second: [] as string[], cost: [] as number[], common: [] as boolean[], cut: [] as boolean[], clue: [] as (string | null)[] };
const twoCount = new Int32Array(words.length);
const phrases = sets.map((_, s) => atlas.phrases(s));
words.forEach((w, i) => {
  for (const p of phrases[w.set]!) {
    const [first, second] = [words[p.first]!, words[p.second]!];
    two.word.push(w.word);
    two.first.push(first.word);
    two.second.push(second.word);
    two.cost.push(p.cost);
    two.common.push(w.common && first.common && second.common);
    two.cut.push(first.word + second.word === w.word || second.word + first.word === w.word);
    two.clue.push(clueOf(meanings, w.word, [first.word, second.word]));
  }
  twoCount[i] = phrases[w.set]!.length;
});
await table('two-words', [
  { name: 'word', kind: 'string', data: two.word },
  { name: 'first', kind: 'string', data: two.first },
  { name: 'second', kind: 'string', data: two.second },
  { name: 'common', kind: 'bool', data: two.common },
  { name: 'cut', kind: 'bool', data: two.cut },
  { name: 'clue', kind: 'string', data: two.clue, nullable: true },
  { name: 'cost', kind: 'float', data: two.cost },
]);

/* ---- one letter more ---- */
const more = { word: [] as string[], letter: [] as string[], result: [] as string[], common: [] as boolean[], shuffled: [] as boolean[] };
const [adds, drops] = [new Int32Array(sets.length), new Int32Array(sets.length)];
const isPutIn = (word: string, letter: string, result: string) => {
  for (let i = 0; i <= word.length; i++) if (word.slice(0, i) + letter + word.slice(i) === result) return true;
  return false;
};
const links = steps.flatMap(({ from, letter, to }) => wordsOf[from]!.flatMap((x) => wordsOf[to]!.map((y) => ({ x, letter, y }))));
for (const { from, to } of steps) {
  adds[from]! += wordsOf[to]!.length;
  drops[to]! += wordsOf[from]!.length;
}
for (const { x, letter, y } of links.sort((p, q) => p.x - q.x || p.y - q.y)) {
  const [w, r] = [words[x]!, words[y]!];
  more.word.push(w.word);
  more.letter.push(letter);
  more.result.push(r.word);
  more.common.push(w.common && r.common);
  more.shuffled.push(!isPutIn(w.word, letter, r.word));
}
await table('one-letter-more', [
  { name: 'word', kind: 'string', data: more.word },
  { name: 'letter', kind: 'string', data: more.letter },
  { name: 'result', kind: 'string', data: more.result },
  { name: 'common', kind: 'bool', data: more.common },
  { name: 'shuffled', kind: 'bool', data: more.shuffled },
]);

/* ---- the words ---- */
const all = words.map((w) => atlas.all(w.word));
say('every word counted');
await table('words', [
  { name: 'word', kind: 'string', data: words.map((w) => w.word) },
  { name: 'letters', kind: 'string', data: words.map((w) => w.entry.letters) },
  { name: 'length', kind: 'int32', data: words.map((w) => w.word.length) },
  { name: 'common', kind: 'bool', data: words.map((w) => w.common) },
  { name: 'listed_by', kind: 'string', data: words.map((w) => w.entry.lists.join(';')) },
  { name: 'scowl_size', kind: 'int32', data: words.map((w) => w.entry.scowl), nullable: true },
  { name: 'one_word', kind: 'strings', data: words.map((w, i) => wordsOf[w.set]!.filter((x) => x !== i).map((x) => words[x]!.word)) },
  { name: 'one_word_count', kind: 'int32', data: words.map((w) => wordsOf[w.set]!.length - 1) },
  { name: 'two_word_count', kind: 'int32', data: twoCount },
  { name: 'one_letter_more_count', kind: 'int32', data: words.map((w) => adds[w.set]!) },
  { name: 'one_letter_less_count', kind: 'int32', data: words.map((w) => drops[w.set]!) },
  { name: 'all_common_count', kind: 'int64', data: all, nullable: true },
]);

/* ---- every entry, and the families ---- */
const orders = new Map(families.map((f) => [f.letters, f.orders]));
await table('entries', [
  { name: 'entry', kind: 'string', data: entries.map((e) => e.entry) },
  { name: 'letters', kind: 'string', data: entries.map((e) => e.letters) },
  { name: 'length', kind: 'int32', data: entries.map((e) => e.letters.length) },
  { name: 'words', kind: 'int32', data: entries.map((e) => e.words) },
  { name: 'listed_by', kind: 'string', data: entries.map((e) => e.lists.join(';')) },
  { name: 'google_books', kind: 'bool', data: entries.map((e) => e.books), nullable: true },
  { name: 'name', kind: 'bool', data: entries.map((e) => e.name), nullable: true },
  { name: 'in_ars_magna', kind: 'bool', data: entries.map((e) => e.known) },
  { name: 'checked', kind: 'bool', data: entries.map((e) => e.checked) },
  { name: 'orders', kind: 'int32', data: entries.map((e) => orders.get(e.letters) ?? 1) },
]);
await table('families', [
  { name: 'letters', kind: 'string', data: families.map((f) => f.letters) },
  { name: 'length', kind: 'int32', data: families.map((f) => f.letters.length) },
  { name: 'entries', kind: 'strings', data: families.map((f) => f.entries.map((e) => e.entry)) },
  { name: 'orders', kind: 'int32', data: families.map((f) => f.orders) },
  { name: 'phrases', kind: 'int32', data: families.map((f) => f.entries.filter((e) => e.words > 1).length) },
  { name: 'names', kind: 'int32', data: families.map((f) => f.entries.filter((e) => e.name).length) },
  { name: 'checked', kind: 'int32', data: families.map((f) => f.entries.filter((e) => e.checked).length) },
]);
await table('same-meaning', [
  { name: 'a', kind: 'string', data: kin.map((k) => k.a) },
  { name: 'b', kind: 'string', data: kin.map((k) => k.b) },
  { name: 'relation', kind: 'string', data: kin.map((k) => k.relation) },
  { name: 'spelling', kind: 'bool', data: kin.map((k) => k.spelling) },
  { name: 'same_root', kind: 'bool', data: kin.map((k) => k.root) },
  { name: 'definition', kind: 'string', data: kin.map((k) => k.gloss) },
]);

const most = all.reduce((a, b, i) => ((b ?? 0n) > (all[a] ?? 0n) ? i : a), 0);
const facts = {
  files,
  sets: sets.length,
  lone: words.filter((_, i) => wordsOf[words[i]!.set]!.length === 1 && twoCount[i] === 0).length,
  oneWordPairs: wordsOf.reduce((n, g) => n + (g.length * (g.length - 1)) / 2, 0),
  largest: wordsOf.reduce((a, b) => (b.length > a.length ? b : a)).map((i) => words[i]!.word),
  most: { word: words[most]!.word, n: String(all[most]) },
  commonTwo: two.common.filter(Boolean).length,
  clues: two.clue.filter(Boolean).length,
  cuts: two.cut.filter(Boolean).length,
  uncounted: all.filter((n) => n === null).length,
  phraseFamilies: families.filter((f) => f.entries.some((e) => e.words > 1)).length,
  kin: { all: kin.length, spelling: kin.filter((k) => k.spelling).length, root: kin.filter((k) => k.root && !k.spelling).length },
  common: words.filter((w) => w.common).length,
  lists: LISTS,
  about,
};
await writeFile(resolve(OUT, 'facts.json'), `${JSON.stringify(facts, null, 2)}\n`);
await card(facts, OUT);
const clues = two.clue.flatMap((clue, i) => (clue ? [[two.word[i]!, two.first[i]!, two.second[i]!, clue] as const] : []));
await writeSite(atlas, families, kin, clues);
say('done');
