import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';

import { artifact } from '../../../test/oracle/old.mjs';
import { finish, Magna, question } from '../src/magna.ts';

let m: Magna;
beforeAll(async () => {
  m = await Magna.load(readFileSync(new URL('../src/magna.wasm', import.meta.url)), artifact('full'), artifact('tiers'), artifact('classes'), artifact('reading'));
});

const ask = (text: string) => {
  const q = question(m, { text, tier: 'standard', kinds: 0, min: 2, max: 0, include: [], exclude: [] } as never);
  finish(q.counting(5e8, 1e8));
  return q;
};

it.each(['dormitory', 'listen', 'the meaning', 'astronomers', 'below the elbow'])('files every anagram of “%s” once, under the words it says', (text) => {
  const q = ask(text);
  const all = (q.count as { n: bigint }).n;
  expect(all).toBeGreaterThan(0n);
  const rows = q.rows(0n, Number(all));
  let next = 0n;
  let leaves = 0;
  const walk = (path: number[], at: bigint, ways: bigint) => {
    const level = q.under(path);
    if (!level || level.length === 0) {
      expect(ways).toBe(1n);
      // By their letters: the text's own row is shown under another spelling.
      const letters = (ids: readonly number[]) => ids.map((i) => [...m.word(i)].sort().join('')).sort();
      expect(letters(rows[Number(at)]!)).toEqual(letters(path));
      expect(at).toBe(next++);
      leaves++;
      return;
    }
    expect(level.reduce((s, w) => s + w.ways, 0n)).toBe(ways);
    expect(level[0]!.at).toBe(at);
    for (const w of level) walk([...path, w.id], w.at, w.ways);
  };
  walk([], 0n, all);
  expect(BigInt(leaves)).toBe(all);
});

it('counts a long text the same from above as from below', () => {
  const q = ask('to be or not to be that is the question');
  const all = (q.count as { n: bigint }).n;
  const top = q.under([])!;
  expect(top.reduce((s, w) => s + w.ways, 0n)).toBe(all);
  for (const part of [7n, 3n, 2n]) {
    const at = all / part;
    const [ids] = q.rows(at, 1);
    expect(q.placeOf(ids!)).toBe(at);
  }
});
