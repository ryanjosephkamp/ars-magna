/**
 * The dictionary as the engine reads it: one flat run of symbols, with the words in filing order.
 *
 * The search works on sets of letters, not on words: `listen`, `silent`, `tinsel` and `enlist` are one step. So words
 * are numbered with every spelling of the same letters side by side, the best known first, and the sets of letters in
 * the order the full list is filed by: longest first, then the best known, then A to Z.
 */
import type { Tier } from './protocol.ts';

/** a to z, the digits, and the symbols a text may use as themselves. */
export const SYMBOLS = 'abcdefghijklmnopqrstuvwxyz0123456789@$!?&%+#';
const CODE = new Uint8Array(128).fill(255);
for (let i = 0; i < SYMBOLS.length; i++) CODE[SYMBOLS.charCodeAt(i)] = i;
export const symbolOf = (char: string): number => CODE[char.charCodeAt(0)] ?? 255;

/** Room kept after the dictionary for the numerals a text's own digits make. */
export const NUMERALS = 4096;
const NUMERAL_ROOM = 1 << 17;

export const TIER_NUMBER: Record<Tier, number> = { common: 0, standard: 1, full: 2, extended: 3 };

export type Book = {
  /** Words and terms together; numerals of a question go after them. */
  readonly size: number;
  /** How many of them are words. */
  readonly words: number;
  readonly text: Uint8Array;
  readonly off: Uint32Array;
  /** The narrowest dictionary that has the word; 9 for a term. */
  readonly tier: Uint8Array;
  /** The class bits of a term; 0 for a word. */
  readonly kind: Uint16Array;
  readonly zipf: Uint8Array;
  readonly pos: Uint16Array;
  readonly use: Uint16Array;
  readonly price: Uint8Array;
  /** Every use a word can have: `[tag, cost]` pairs, by the numbers in `use`. */
  readonly uses: readonly (readonly (readonly [number, number])[])[];
  /** Which set of letters each word is, and where each set starts. */
  readonly set: Uint32Array;
  readonly setAt: Uint32Array;
  /** Word numbers from A to Z, and then the terms from A to Z. */
  readonly alpha: Uint32Array;
};

type Sections = { words?: Uint8Array; zipf?: Uint8Array; pos?: Uint8Array };

function sections(dict: Uint8Array): { count: number; at: Sections } {
  const view = new DataView(dict.buffer, dict.byteOffset, dict.byteLength);
  if (dict.length < 24 || String.fromCharCode(...dict.subarray(0, 8)) !== 'ARSMAGNA') throw new Error('not an Ars Magna artifact');
  if (view.getUint16(8, true) !== 1) throw new Error(`unsupported format version ${view.getUint16(8, true)}`);
  const at: Sections = {};
  for (let i = 0; i < view.getUint16(18, true); i++) {
    const e = 24 + i * 12;
    const from = view.getUint32(e + 4, true);
    const part = dict.subarray(from, from + view.getUint32(e + 8, true));
    const kind = view.getUint32(e, true);
    if (kind === 1) at.words = part;
    else if (kind === 3) at.zipf = part;
    else if (kind === 4) at.pos = part;
  }
  if (!at.words) throw new Error('missing words section');
  return { count: view.getUint32(12, true), at };
}

/** Only the short words, which are the ones a term could be. */
function* eachWord(payload: Uint8Array, words: number): Generator<string> {
  const now = new Uint8Array(256);
  for (let i = 0, p = 0; i < words; i++) {
    let n = payload[p++]!;
    for (let b = payload[p++]!; b !== 0; b = payload[p++]!) now[n++] = b;
    if (n <= 16) yield String.fromCharCode(...now.subarray(0, n));
  }
}

/** Two numbers for each symbol; a word's sums say which letters it has, whatever their order. */
const MARK_A = new Uint32Array(64);
const MARK_B = new Uint32Array(64);
for (let i = 0, x = 0x9e3779b9; i < 64; i++) {
  const next = () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x;
  };
  MARK_A[i] = next();
  MARK_B[i] = next();
}

export function readBook(dict: Uint8Array, tiers: Uint8Array | null, classes: Uint8Array | null, reading: Uint8Array | null): Book {
  const { count: words, at } = sections(dict);
  const payload = at.words!;
  let terms: { text: string; bits: number }[] = [];
  if (classes) {
    const view = new DataView(classes.buffer, classes.byteOffset, classes.byteLength);
    for (let i = 0, p = 16, n = view.getUint32(12, true); i < n; i++) {
      const length = classes[p + 2]!;
      terms.push({ bits: view.getUint16(p, true), text: String.fromCharCode(...classes.subarray(p + 3, p + 3 + length)) });
      p += 3 + length;
    }
  }
  // A term that is a word of the list is the word.
  if (terms.length > 0) {
    const listed = new Set(terms.map((t) => t.text));
    for (const word of eachWord(payload, words)) if (listed.has(word)) terms = terms.filter((t) => t.text !== word);
  }
  const size = words + terms.length;

  // The words from A to Z, as they come.
  const from = new Uint32Array(size + 1);
  let raw = new Uint8Array(payload.length * 3);
  let end = 0;
  let last = 0;
  for (let i = 0, p = 0; i < words; i++) {
    from[i] = end;
    const shared = payload[p++]!;
    if (end + 320 > raw.length) { const more = new Uint8Array(raw.length * 2); more.set(raw); raw = more; }
    for (let k = 0; k < shared; k++) raw[end + k] = raw[last + k]!;
    last = end;
    end += shared;
    for (let b = payload[p++]!; b !== 0; b = payload[p++]!) raw[end++] = b - 97;
  }
  for (let i = 0; i < terms.length; i++) {
    from[words + i] = end;
    for (const c of terms[i]!.text) raw[end++] = symbolOf(c);
  }
  from[size] = end;

  // Words with the same letters find each other by the sums of their letters' marks.
  const slots = 1 << 20;
  const table = new Int32Array(slots).fill(-1);
  const sumB = new Uint32Array(size);
  const sumA = new Uint32Array(size);
  const group = new Uint32Array(size);
  const first = new Uint32Array(size);
  const zipf = new Uint8Array(size);
  if (at.zipf) zipf.set(at.zipf);
  let groups = 0;
  for (let i = 0; i < size; i++) {
    let a = 0;
    let b = 0;
    for (let k = from[i]!; k < from[i + 1]!; k++) { a = (a + MARK_A[raw[k]!]!) >>> 0; b = (b + MARK_B[raw[k]!]!) >>> 0; }
    sumA[i] = a;
    sumB[i] = b;
    let h = (a ^ (b >>> 11)) & (slots - 1);
    for (; ; h = (h + 1) & (slots - 1)) {
      const g = table[h]!;
      if (g < 0) { table[h] = groups; first[groups] = i; group[i] = groups++; break; }
      const f = first[g]!;
      if (sumA[f] === a && sumB[f] === b) {
        group[i] = g;
        // Words come from A to Z and before terms, so a tie keeps the one that is there.
        if (i < words && zipf[i]! > zipf[f]!) first[g] = i;
        break;
      }
    }
  }

  const SPAN = 2 ** 19;
  const keys = new Float64Array(groups);
  for (let g = 0; g < groups; g++) {
    const f = first[g]!;
    keys[g] = ((255 - (from[f + 1]! - from[f]!)) * 256 + (255 - zipf[f]!)) * SPAN + f;
  }
  keys.sort();
  const place = new Uint32Array(groups);
  for (let r = 0; r < groups; r++) place[group[keys[r]! % SPAN]!] = r;
  const order = new Float64Array(size);
  for (let i = 0; i < size; i++) order[i] = ((place[group[i]!]! * 2 + (i < words ? 0 : 1)) * 256 + (255 - zipf[i]!)) * SPAN + i;
  order.sort();

  const room = size + NUMERALS;
  const text = new Uint8Array(end + NUMERAL_ROOM);
  const off = new Uint32Array(room + 1);
  const tier = new Uint8Array(room).fill(9);
  const kind = new Uint16Array(room);
  const bytes = new Uint8Array(room);
  const pos = new Uint16Array(room);
  const use = new Uint16Array(room);
  const price = new Uint8Array(room).fill(160);
  const set = new Uint32Array(size);
  const setAt = new Uint32Array(groups + 1);
  const alpha = new Uint32Array(size);

  let uses: Book['uses'] = [[[0, 0]]];
  let useCol: Uint16Array | null = null;
  let termRows = true;
  let priceCol: Uint8Array | null = null;
  if (reading) {
    const view = new DataView(reading.buffer, reading.byteOffset, reading.byteLength);
    const rows = view.getUint32(8, true);
    const head = view.getUint32(12, true);
    if (rows < words) throw new Error(`the reading file has ${rows} rows for ${words} words`);
    // The rows are the words and then the terms the file was made for. Other terms have no reading of their own.
    termRows = rows === size;
    uses = (JSON.parse(new TextDecoder().decode(reading.subarray(16, 16 + head))) as { uses: Book['uses'] }).uses;
    useCol = new Uint16Array(reading.slice(16 + head, 16 + head + rows * 2).buffer);
    priceCol = reading.subarray(16 + head + rows * 2, 16 + head + rows * 3);
  }
  const bit = (list: number, i: number) => {
    const bytesEach = Math.ceil(words / 8);
    return tiers ? tiers[16 + list * bytesEach + (i >> 3)]! >> (i & 7) & 1 : 1;
  };
  let out = 0;
  let was = -1;
  for (let r = 0; r < size; r++) {
    const i = order[r]! % SPAN;
    const g = place[group[i]!]!;
    if (g !== was) { setAt[g] = r; was = g; }
    set[r] = g;
    alpha[i] = r;
    off[r] = out;
    for (let k = from[i]!; k < from[i + 1]!; k++) text[out++] = raw[k]!;
    bytes[r] = zipf[i]!;
    if (i < words) {
      tier[r] = bit(0, i) ? 0 : bit(1, i) ? 1 : bit(2, i) ? 2 : 3;
      if (at.pos) pos[r] = at.pos[2 * i]! | (at.pos[2 * i + 1]! << 8);
    } else kind[r] = terms[i - words]!.bits;
    if (useCol && priceCol && (i < words || termRows)) { use[r] = useCol[i]!; price[r] = priceCol[i]!; }
  }
  setAt[groups] = size;
  off.fill(out, size);
  return { size, words, text, off, tier, kind, zipf: bytes, pos, use, price, uses, set, setAt, alpha };
}
