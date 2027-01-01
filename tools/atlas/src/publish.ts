/**
 * `pnpm atlas:publish [--private] [--dry-run] [--repo=owner/name]` puts the built atlas on Hugging Face.
 *
 * It uploads what `pnpm atlas:build` left in `dataset-atlas/`, after checking each file against the hash the build wrote.
 * The token comes from `HF_TOKEN`, or from the file `hf auth login` writes.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

import { REPO, type Facts } from './card.ts';
import { ROOT } from './sources.ts';

const argv = process.argv.slice(2);
const has = (name: string) => argv.includes(`--${name}`);
const name = argv.find((a) => a.startsWith('--repo='))?.slice(7) ?? REPO;
const out = resolve(ROOT, 'dataset-atlas');

async function token(): Promise<string> {
  const env = process.env['HF_TOKEN'];
  if (env) return env;
  const stored = await readFile(resolve(homedir(), '.cache/huggingface/token'), 'utf8').catch(() => '');
  if (stored.trim()) return stored.trim();
  throw new Error('no Hugging Face token: set HF_TOKEN or run `hf auth login`');
}

const facts = JSON.parse(await readFile(resolve(out, 'facts.json'), 'utf8').catch(() => { throw new Error('nothing to publish: run `pnpm atlas:build` first'); })) as Facts;
const files: { path: string; content: Blob }[] = [];
for (const path of ['README.md', 'NOTICES.md', ...facts.files.map((f) => f.file)]) {
  const bytes = await readFile(resolve(out, path));
  const pinned = facts.files.find((f) => f.file === path)?.sha256;
  if (pinned && createHash('sha256').update(bytes).digest('hex') !== pinned) throw new Error(`${path} is not the file the build wrote`);
  files.push({ path, content: new Blob([new Uint8Array(bytes)]) });
  console.log(`${path}  ${bytes.length.toLocaleString('en-US')} bytes`);
}

if (has('dry-run')) {
  console.log(`dry run: nothing uploaded to ${name}`);
} else {
  const { createRepo, repoExists, uploadFiles } = await import('@huggingface/hub');
  const accessToken = await token();
  const repo = { type: 'dataset' as const, name };
  if (!(await repoExists({ repo, accessToken }))) await createRepo({ repo, accessToken, license: 'cc-by-sa-4.0', private: has('private') });
  await uploadFiles({ repo, accessToken, commitTitle: 'Ars Magna Atlas 1.0', files });
  console.log(`published https://huggingface.co/datasets/${name}`);
  if (!has('private')) console.log('to link to it from the site, set `published: true` in apps/web/src/dataset.ts and build again');
}
