// Makes the sound file: how each word of the dictionary is stressed and what it rhymes with, for writing in verse.
//   node tools/reading/sound.mjs   (after dict:build)
//   The CMU Pronouncing Dictionary (the cmu-pronouncing-dictionary package) says how a word is said.
//
// apps/web/public/dict/sound.<hash>.bin: "ARSMSND1", u32 count, u32 length of a JSON head, the head, then three columns with
// one row for each word of the dictionary, A to Z: stress (u8, an index into head.stress, 0 for a word it does not know),
// rhyme (u16, 0 for none: the last stressed vowel and what follows it), and onset (u8, the sound before that vowel, since
// "rain" and "terrain" have the same one and do not rhyme).
import { readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants } from 'node:zlib';
import { dictionary } from 'cmu-pronouncing-dictionary';
import { decodeDict } from '../dict-build/src/format.ts';

const DICT = new URL('../../apps/web/public/dict/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', DICT), 'utf8'));
const { words } = decodeDict(new Uint8Array(readFileSync(new URL(manifest.files.full.name, DICT))));
const stress = [''], rhymes = [''], onsets = [''];
const place = (list, item) => { const i = list.indexOf(item); return i >= 0 ? i : list.push(item) - 1; };
const rhymeOf = new Map([['', 0]]);
const n = words.length, a = new Uint8Array(n), b = new Uint16Array(n), c = new Uint8Array(n);
let known = 0;
words.forEach((word, i) => {
  const said = dictionary[word];
  if (!said) return;
  known++;
  const sounds = said.split(' ');
  const beats = sounds.filter((s) => /\d$/.test(s)).map((s) => s.at(-1)).join('');
  a[i] = place(stress, beats);
  let at = sounds.findLastIndex((s) => /[12]$/.test(s));
  if (at < 0) at = sounds.findLastIndex((s) => /\d$/.test(s));
  const rhyme = sounds.slice(at).map((s) => s.replace(/\d$/, '')).join(' ');
  if (!rhymeOf.has(rhyme)) { rhymeOf.set(rhyme, rhymes.length); rhymes.push(rhyme); }
  b[i] = rhymeOf.get(rhyme);
  c[i] = place(onsets, sounds[at - 1] && !/\d$/.test(sounds[at - 1]) ? sounds[at - 1] : '');
});
const head = Buffer.from(JSON.stringify({ stress }));
const size = Buffer.alloc(8);
size.writeUInt32LE(n, 0);
size.writeUInt32LE(head.length, 4);
const file = Buffer.concat([Buffer.from('ARSMSND1'), size, head, a, Buffer.from(b.buffer), c]);
const name = `sound.${createHash('sha256').update(file).digest('hex').slice(0, 12)}.bin`;
for (const old of readdirSync(DICT)) if (old.startsWith('sound.')) rmSync(new URL(old, DICT));
const small = brotliCompressSync(file, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22 } });
writeFileSync(new URL(name, DICT), file);
writeFileSync(new URL(`${name}.br`, DICT), small);
writeFileSync(new URL('sound.json', DICT), `${JSON.stringify({ sound: { name, bytes: file.length, brotliBytes: small.length } })}\n`);
console.log(`${known} of ${n} words, ${stress.length - 1} stress patterns, ${rhymes.length - 1} rhymes, ${onsets.length - 1} onsets; ${name} ${file.length} (${small.length})`);
