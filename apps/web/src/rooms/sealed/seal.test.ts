import { beforeAll, describe, expect, it } from 'vitest';
import { loadMagna } from '@ars-magna/engine/core';
import { DICT_DIR, REPO_ROOT, fileFetch } from '@ars-magna/engine/files';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { block, fromNumber, lexicon, shuffle, toNumber } from './code.ts';
import { linesOf, refused, Sealer } from './seal.ts';
import { COVERS } from './texts.ts';

const lex = lexicon(['the', 'you', 'to', 'at', 'meet', 'noon', 'me', 'dont']);
const key = new Uint32Array(8).map((_, i) => i * 0x01010101);

describe('code', () => {
  it('is ChaCha20 (RFC 8439, 2.3.2)', () => {
    const bytes = new Uint8Array(32).map((_, i) => i);
    const out = block(new Uint32Array(bytes.buffer), 1, 0x09000000, 0x4a000000, 0);
    expect([...out.slice(0, 4)]).toEqual([0xe4e7f110, 0x15593bd1, 0x1fdd0f50, 0xc47120a3]);
  });

  it('gives back every message, in words it knows and words it does not', () => {
    for (const said of ['noon', 'meet me at noon', 'the zyzzyva is at 221b', "o'clock?", 'the '.repeat(24).trim()]) {
      for (const spare of [0n, 1n, 12345678901234567890n]) {
        expect(fromNumber(lex, key, toNumber(lex, key, said, spare)!)?.join(' ')).toBe(said);
      }
    }
    expect(toNumber(lex, key, 'the '.repeat(25))).toBeNull();
    expect(toNumber(lex, key, '  ')).toBeNull();
  });

  it('shuffles every number below n to another, and back', () => {
    for (const n of [1n, 2n, 7n, 256n, 1000n]) {
      const { there, back } = shuffle(key, n);
      const seen = new Set<bigint>();
      for (let x = 0n; x < n; x++) {
        const y = there(x);
        expect(y < n && y >= 0n).toBe(true);
        expect(back(y)).toBe(x);
        seen.add(y);
      }
      expect(BigInt(seen.size)).toBe(n);
    }
    const big = 21_013_558_143_554_000_123n;
    const { there, back } = shuffle(key, big);
    for (let x = 0n; x < 50n; x++) expect(back(there(big - 1n - x))).toBe(big - 1n - x);
  });
});

describe('sealing', () => {
  let sealer: Sealer;
  beforeAll(async () => {
    const wasm = await readFile(resolve(REPO_ROOT, 'packages/engine/src/magna.wasm'));
    const { engine } = await loadMagna('/dict', fileFetch(DICT_DIR, '/dict/'), wasm);
    sealer = new Sealer(engine);
  });

  const sorted = (text: string) => [...text.toLowerCase()].filter((c) => /[a-z]/.test(c)).sort().join('');

  it.each(COVERS.map((cover) => cover.text))('hides a message in %s', async (text) => {
    for (const [said, phrase] of [['call home', ''], ['meet me at noon', 'open sesame']] as const) {
      const sealed = await sealer.seal(text, said, phrase);
      if (refused(sealed)) throw new Error(sealed.why);
      // Letter for letter the same text, line by line, and the words in any order still say it.
      expect(sealed.lines.map((l) => sorted(l.words.join('')))).toEqual(linesOf(text).map(sorted));
      const sent = sealed.lines.map((l) => [...l.words].sort().join(' ')).join('\n');
      const opened = await sealer.open(sent, phrase);
      if (refused(opened)) throw new Error(opened.why);
      expect(opened.message.join(' ')).toBe(said);
      expect(opened.lines.map((l) => l.place)).toEqual(sealed.lines.map((l) => l.place));
      const wrong = await sealer.open(sent, `${phrase}x`);
      expect(refused(wrong) || wrong.message.join(' ') !== said).toBe(true);
    }
  }, 60_000);

  it('says when there is no room, and which word it does not know', async () => {
    expect(await sealer.seal('a short text here', 'the key is under the blue pot by the door', '')).toMatchObject({ why: 'room' });
    expect(await sealer.open('two roads in yellow zzxq', '')).toMatchObject({ why: 'word', word: 'zzxq' });
  });
});
