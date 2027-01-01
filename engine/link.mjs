// Turns the one object file clang makes from engine.c into a module a page can load, so no separate linker is needed.
//   clang --target=wasm32 ... -c -o engine.o engine.c && node link.mjs engine.o ../kit/engine.wasm
// It does what wasm-ld does for a single file with nothing left to find: gives the data and the stack their places,
// writes those places into the code, and lists the exports.
import { readFileSync, writeFileSync } from 'node:fs';
const [, , from, to] = process.argv, b = readFileSync(from), STACK = 262144, BASE = 1024;
let p = 8;
const u = () => { let r = 0, s = 0, x; do { x = b[p++]; r += (x & 127) * 2 ** s; s += 7; } while (x & 128); return r; };
const i = () => { let r = 0n, s = 0n, x; do { x = b[p++]; r |= BigInt(x & 127) << s; s += 7n; } while (x & 128); return Number(BigInt.asIntN(64, x & 64 ? r | (-1n << s) : r)); };
const str = () => { const n = u(), s = b.toString('utf8', p, p + n); p += n; return s; };
const leb = (n) => { const o = []; do { let x = n % 128; n = Math.floor(n / 128); if (n) x |= 128; o.push(x); } while (n); return o; };
const sleb = (n) => { const o = []; for (;;) { const x = n & 127; n >>= 7; if ((n === 0 && !(x & 64)) || (n === -1 && x & 64)) { o.push(x); return o; } o.push(x | 128); } };

const parts = {}, order = [];
while (p < b.length) { const id = b[p++], size = u(), at = p; if (id === 0) { const n = str(); parts[n] = { at: p, end: at + size }; } else parts[id] = { at, end: at + size }; order.push(id); p = at + size; }

/* what the file expects to be given: memory, and where the stack is */
let stack = false;
if (parts[2]) { p = parts[2].at; for (let n = u(); n--;) { str(); const name = str(), kind = b[p++]; if (kind === 0) throw new Error('needs a function: ' + name); if (kind === 1) { p++; const f = b[p++]; u(); if (f & 1) u(); } if (kind === 2) { const f = b[p++]; u(); if (f & 1) u(); } if (kind === 3) { p += 2; if (name === '__stack_pointer') stack = true; else throw new Error('needs a global: ' + name); } } }

/* where each piece of data goes */
const seg = []; let end = BASE; const code = Buffer.from(b);
if (parts[11]) { p = parts[11].at; for (let n = u(); n--;) { const kind = u(); if (kind !== 0) throw new Error('unexpected data'); p++; const off = i(); p++; const size = u(); seg.push({ off, size, at: p }); p += size; end = Math.max(end, BASE + off + size); } }
const top = (Math.ceil(end / 64) * 64) + STACK, heap = top;

const syms = []; p = parts.linking.at; if (u() !== 2) throw new Error('linking version');
while (p < parts.linking.end) { const kind = b[p++], size = u(), stop = p + size; if (kind === 8) for (let n = u(); n--;) { const k = b[p++], f = u(), out = f & 16, s = { k };
  if (k === 0 || k === 2 || k === 4 || k === 5) { s.index = u(); if (!out || f & 64) s.name = str(); } else if (k === 1) { s.name = str(); if (!out) { const g = u(), o = u(); u(); s.addr = BASE + seg[g].off + o; } else if (s.name === '__heap_base') s.addr = heap; else throw new Error('missing data: ' + s.name); } else s.index = u(); syms.push(s); } p = stop; }

for (const [name, sec] of [['reloc.CODE', 10], ['reloc.DATA', 11]]) { if (!parts[name]) continue; p = parts[name].at; u();
  for (let n = u(); n--;) { const kind = b[p++], off = u(), sym = u(), add = kind >= 3 && kind <= 5 ? i() : 0, at = parts[sec].at + off; if (kind === 0 || kind === 6 || kind === 7) continue; if (kind < 3 || kind > 5) throw new Error('relocation ' + kind);
    let v = syms[sym].addr + add; if (kind === 5) { code.writeUInt32LE(v >>> 0, at); continue; }
    for (let q = 0; q < 5; q++) { code[at + q] = (v & 127) | (q < 4 ? 128 : 0); v = kind === 4 ? v >> 7 : v >>> 7; } } }

const out = [Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])], put = (id, bytes) => out.push(Buffer.from([id, ...leb(bytes.length)]), Buffer.from(bytes)), raw = (id) => { if (parts[id]) put(id, code.subarray(parts[id].at, parts[id].end)); };
raw(1); raw(3); put(5, [1, 0, ...leb(Math.ceil(heap / 65536))]); if (stack) put(6, [1, 0x7f, 1, 0x41, ...sleb(top), 0x0b]);
p = parts[7].at; const n = u(), rest = b.subarray(p, parts[7].end), mem = Buffer.from('memory'); put(7, [...leb(n + 1), mem.length, ...mem, 2, 0, ...rest]);
/* memory starts out as zeros, so data that is only zeros can stay out of the file */
const say = seg.filter((s) => { for (let q = 0; q < s.size; q++) if (code[s.at + q]) return true; return false; });
if (parts[12]) put(12, leb(say.length)); raw(10);
{ const d = [...leb(say.length)]; for (const s of say) { d.push(0, 0x41, ...sleb(BASE + s.off), 0x0b, ...leb(s.size)); for (let q = 0; q < s.size; q++) d.push(code[s.at + q]); } put(11, d); }
const wasm = Buffer.concat(out); if (!WebAssembly.validate(wasm)) throw new Error('that did not make a valid module'); writeFileSync(to, wasm); console.log(to, wasm.length, 'bytes');
