/**
 * A message as a number, and a number as another number that says nothing about it. All of it is whole-number
 * arithmetic, so every browser gets the same answer.
 */

/** Words in the order people use them, most used first. */
export type Lexicon = { readonly words: readonly string[]; readonly place: ReadonlyMap<string, number> };

export function lexicon(words: readonly string[]): Lexicon {
  return { words, place: new Map(words.map((w, i) => [w, i])) };
}

/** What a word that is not in the lexicon is spelled with. */
const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789'-.,?!:/@#$&+=";
const SPELL = BigInt(LETTERS.length + 1);

/**
 * How often each word is expected: about as often as its place in the order says, which is close to how language
 * goes. The common words come out as small numbers and the rare ones as larger.
 */
type Model = { readonly from: Float64Array; readonly total: number };
const models = new WeakMap<Lexicon, Model>();
function modelOf(lex: Lexicon): Model {
  const kept = models.get(lex);
  if (kept) return kept;
  const n = lex.words.length;
  const from = new Float64Array(n + 2);
  const share = (i: number) => Math.max(1, Math.floor(40_000_000 / (10 * i + 27)));
  for (let i = 0; i < n; i++) from[i + 1] = from[i]! + share(i);
  // One place more: a word spelled out letter by letter.
  from[n + 1] = from[n]! + Math.floor(from[n]! / 24);
  const model = { from, total: from[n + 1]! };
  models.set(lex, model);
  return model;
}

function push(x: bigint, { from, total }: Model, i: number): bigint {
  const [low, size] = [BigInt(from[i]!), BigInt(from[i + 1]! - from[i]!)];
  return (x / size) * BigInt(total) + low + (x % size);
}

function pull(x: bigint, { from, total }: Model): [number, bigint] {
  const at = Number(x % BigInt(total));
  let [lo, hi] = [0, from.length - 2];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (from[mid]! <= at) lo = mid;
    else hi = mid - 1;
  }
  return [lo, BigInt(from[lo + 1]! - from[lo]!) * (x / BigInt(total)) + BigInt(at - from[lo]!)];
}

export function wordsOf(message: string): string[] {
  return message
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’]/g, "'")
    .split(/\s+/)
    .map((w) => [...w].filter((c) => LETTERS.includes(c)).join(''))
    .filter((w) => w.length > 0);
}

/** How often a message has one word, two, and so on: a message may have as many as there are here. */
const COUNTS = [6, 12, 20, 24, 24, 20, 17, 14, 11, 9, 7, 6, 5, 4, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1];
const COUNT: Model = (() => {
  const from = new Float64Array(COUNTS.length + 1);
  COUNTS.forEach((n, i) => (from[i + 1] = from[i]! + n));
  return { from, total: from[COUNTS.length]! };
})();
const CHECK = 512n;

/**
 * A message as a whole number: the shorter and plainer it is, the smaller. `spare` can be any number at all. It makes
 * no difference to what is read back, so each one gives another number that says the same thing.
 */
export function toNumber(lex: Lexicon, key: Key, message: string, spare = 0n): bigint | null {
  const words = wordsOf(message).map((word) => {
    const place = lex.place.get(word) ?? lex.place.get(word.replaceAll("'", ''));
    return place === undefined ? word : place;
  });
  if (words.length === 0 || words.length > COUNTS.length) return null;
  const model = modelOf(lex);
  let x = spare;
  for (const word of [...words].reverse()) {
    if (typeof word === 'number') {
      x = push(x, model, word);
      continue;
    }
    x *= SPELL;
    for (const c of [...word].reverse()) x = x * SPELL + BigInt(LETTERS.indexOf(c) + 1);
    x = push(x, model, lex.words.length);
  }
  const said = words.map((w) => (typeof w === 'number' ? lex.words[w]! : w));
  return push(x, COUNT, words.length - 1) * CHECK + checkOf(key, said);
}

/** A message as its reader will see it: lowercase words, and only the marks that can be sent. */
export function sayable(lex: Lexicon, message: string): string {
  return wordsOf(message)
    .map((w) => (!lex.place.has(w) && lex.place.has(w.replaceAll("'", '')) ? w.replaceAll("'", '') : w))
    .join(' ');
}

/** The words a number says, or null when it says nothing: one number in 512 passes by chance. */
export function fromNumber(lex: Lexicon, key: Key, x: bigint): string[] | null {
  const model = modelOf(lex);
  const check = x % CHECK;
  let count: number;
  [count, x] = pull(x / CHECK, COUNT);
  const words: string[] = [];
  for (let i = 0; i <= count; i++) {
    let at: number;
    [at, x] = pull(x, model);
    if (at < lex.words.length) {
      words.push(lex.words[at]!);
      continue;
    }
    let word = '';
    for (;;) {
      const c = Number(x % SPELL);
      x /= SPELL;
      if (c === 0) break;
      word += LETTERS[c - 1]!;
      if (word.length > 60) return null;
    }
    if (word === '') return null;
    words.push(word);
  }
  return checkOf(key, words) === check ? words : null;
}

function checkOf(key: Key, words: readonly string[]): bigint {
  let sum = 0;
  [...words.join(' ')].forEach((c, i) => (sum ^= block(key, 0xffff, i, c.charCodeAt(0), words.length)[0]!));
  return BigInt(sum >>> 23);
}

/* ---- a number that says nothing about the one it came from ---- */

export type Key = Uint32Array;

/** The ChaCha20 block: sixteen words that nobody can tell from chance without the key. */
export function block(key: Key, a: number, b: number, c: number, d: number): Uint32Array {
  const start = new Uint32Array([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574, ...key, a, b, c, d]);
  const s = start.slice();
  const turn = (i: number, j: number, k: number, l: number) => {
    const mix = (p: number, q: number, r: number, by: number) => {
      s[p] = s[p]! + s[q]!;
      const v = s[r]! ^ s[p]!;
      s[r] = (v << by) | (v >>> (32 - by));
    };
    mix(i, j, l, 16);
    mix(k, l, j, 12);
    mix(i, j, l, 8);
    mix(k, l, j, 7);
  };
  for (let round = 0; round < 10; round++) {
    turn(0, 4, 8, 12);
    turn(1, 5, 9, 13);
    turn(2, 6, 10, 14);
    turn(3, 7, 11, 15);
    turn(0, 5, 10, 15);
    turn(1, 6, 11, 12);
    turn(2, 7, 8, 13);
    turn(3, 4, 9, 14);
  }
  return s.map((v, i) => v + start[i]!);
}

const WORD = 0xffffffffn;
const ROUNDS = 12;

/** A shuffle of the numbers below `n` that the key alone decides, and its way back. */
export function shuffle(key: Key, n: bigint): { there(x: bigint): bigint; back(x: bigint): bigint } {
  const bits = Math.max(8, (n - 1n).toString(2).length);
  const low = BigInt(bits >> 1);
  const [lowMask, highMask] = [(1n << low) - 1n, (1n << (BigInt(bits) - low)) - 1n];
  const mixed = (round: number, half: bigint) => {
    const out = block(key, round, Number(half & WORD), Number((half >> 32n) & WORD), Number(half >> 64n) ^ bits);
    return BigInt(out[0]!) | (BigInt(out[1]!) << 32n) | (BigInt(out[2]!) << 64n);
  };
  const once = (x: bigint, back: boolean) => {
    let [high, down] = [x >> low, x & lowMask];
    for (let i = 0; i < ROUNDS; i++) {
      const round = back ? ROUNDS - 1 - i : i;
      if (round % 2 === 0) high ^= mixed(round, down) & highMask;
      else down ^= mixed(round, high) & lowMask;
    }
    return (high << low) | down;
  };
  // The halves cover a power of two, so a number that lands past the end goes around again until it does not.
  const go = (x: bigint, back: boolean) => {
    do x = once(x, back);
    while (x >= n);
    return x;
  };
  return { there: (x) => go(x, false), back: (x) => go(x, true) };
}

const OPEN = 'ars magna sealed 1';

/** The key a passphrase makes for one set of letters; without a passphrase, a key everyone has. */
export async function keyFrom(passphrase: string, letters: string): Promise<Key> {
  const text = new TextEncoder();
  const secret = await crypto.subtle.importKey('raw', text.encode(passphrase || OPEN), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(`${OPEN}:${letters}`), iterations: passphrase ? 600_000 : 1 },
    secret,
    256,
  );
  return new Uint32Array(bits);
}
