import { readFileSync } from 'node:fs';
const here = new URL('./', import.meta.url);
let src = readFileSync(new URL('live-worker.js', here), 'utf8'); src = src.slice(0, src.indexOf('async function Ot('));
const mod = await import('data:text/javascript,' + encodeURIComponent(src + ';export { G as Engine, ut as imports, At as init };'));
const D = new URL('../../apps/web/public/dict/', here), man = JSON.parse(readFileSync(new URL('manifest.json', D)));
export const artifact = (k) => new Uint8Array(readFileSync(new URL(man.files[k].name, D)));
export async function old() { const m = new WebAssembly.Module(readFileSync(new URL('live.wasm', here))); mod.init(new WebAssembly.Instance(m, mod.imports()), m); return new mod.Engine(artifact('full'), artifact('tiers'), artifact('classes')); }
