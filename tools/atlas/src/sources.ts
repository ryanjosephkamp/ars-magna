/** The files the atlas is made from, each pinned to a revision and a hash, fetched once and kept in `.cache/`. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CACHE = resolve(ROOT, '.cache/atlas');

export type Source = { readonly repo: string; readonly revision: string; readonly file: string; readonly sha256: string };

export const SOURCES = {
  /** 1,179,657 strings that at least one of six open word lists has, with which lists they are. */
  lists: {
    repo: 'ryanjosephkamp/ceol-universe-open',
    revision: '2a89106c450785a782ddfb3b09f1e1fee044ed89',
    file: 'data/open-lists.parquet',
    sha256: 'beb133fc59d017168f81317800a19bdc6049c86e83f2e331686a37fb9038b3f0',
  },
  /** Every word the site's search knows. */
  vocabulary: {
    repo: 'ryanjosephkamp/ars-magna-vocabulary',
    revision: '58fe0bdc6d6d694a7b71deaf3f43425896fc0f25',
    file: 'vocabulary.txt',
    sha256: '62839b437c7a0c4fb74e1075f91637f72a13ae383e845dfea61f2055ca45e710',
  },
} as const satisfies Record<string, Source>;

export async function source({ repo, revision, file, sha256 }: Source): Promise<Buffer> {
  const kept = resolve(CACHE, sha256);
  let bytes: Buffer;
  try {
    bytes = await readFile(kept);
  } catch {
    const response = await fetch(`https://huggingface.co/datasets/${repo}/resolve/${revision}/${file}`);
    if (!response.ok) throw new Error(`${repo}/${file}: HTTP ${response.status}`);
    bytes = Buffer.from(await response.arrayBuffer());
    await mkdir(CACHE, { recursive: true });
    await writeFile(kept, bytes);
  }
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== sha256) throw new Error(`${repo}/${file} is not the file that was pinned: ${got}`);
  return bytes;
}
