/**
 * Writes lines of verse out of a title's letters: each uses every letter exactly once, keeps the beat, and ends on a
 * rhyme.
 *
 * A line is found from both ends. Its last word is chosen first, for the rhyme, and its letters are set aside. The rest
 * is said a word at a time from the front, many lines side by side, and at every beat only the most promising go on: the
 * ones that read well by the engine's grammar, keep the meter, and have not left themselves a pile of awkward letters.
 */
import type { Magna } from '@ars-magna/engine/magna';
import { TAGS, tables, vowel } from '@ars-magna/engine/grammar';

export type Sounds = { readonly stress: readonly string[]; readonly beat: Uint8Array; readonly rhyme: Uint16Array; readonly onset: Uint8Array };

export function readSounds(file: Uint8Array): Sounds {
  if (String.fromCharCode(...file.subarray(0, 8)) !== 'ARSMSND1') throw new Error('not a sound file');
  const view = new DataView(file.buffer, file.byteOffset);
  const n = view.getUint32(8, true);
  const length = view.getUint32(12, true);
  const { stress } = JSON.parse(new TextDecoder().decode(file.subarray(16, 16 + length))) as { stress: string[] };
  let at = 16 + length;
  const beat = file.slice(at, (at += n));
  const rhyme = new Uint16Array(file.slice(at, (at += 2 * n)).buffer);
  return { stress, beat, rhyme, onset: file.slice(at, at + n) };
}

export type Line = { readonly words: readonly string[]; readonly cost: number; readonly rhyme: number };
export type Ending = { readonly word: string; readonly rhyme: number; readonly onset: number; readonly cost: number };

/** Words that hang on the next one, and so cannot end a line or carry a beat well. */
const LIGHT = new Set(
  'a an the and or but nor of in on at to for from by with as if than that this these those my your his her its our their i me we us he him she it they them you is am are was were be been has have had do does did can could will would shall should may might must not no so up out off who whom whose which what when where while till until into onto upon some any each every such too very just more most much how why'.split(' '),
);
const NOT_AT_THE_END = new Set('a an the and or but nor of in at to for from by with as if than my your his her its our their i we he she they is am are was were be been has have had do does did can could will would shall should may might must who whom whose which while till until into onto upon every such too very just how re ma pa ha ho um uh hm'.split(' '));
/** Left out of verse: sounds, shortenings, letters' names, and slang the lists keep. */
const NOT_IN_VERSE = new Set('onto unto ditto sic wen ne hm um uh ma pa ha ho hi eh ah oh re id em en ti la fa ad ads op ops ex mu nu pi tv ok okay dr mr mrs etc co inc ltd vs ie eg pm am bi ax hey yo ya ye huh nah yeah wow gee oi ow aha shh duh lo'.split(' '));

/** A poem out of somebody's name should not swear at them. The search leaves nothing out; this does. */
const RUDE = /^(ass|asses|arse|arses|anal|anus|bitch.*|bastard.*|boob.*|butt|cock|cocks|coon.*|crap.*|cum|cums|cunt.*|dick.*|dyke.*|fag.*|fart.*|fuck.*|gook.*|homo|homos|horny|hooker.*|kike.*|negro.*|nigg.*|penis.*|piss.*|porn.*|prick.*|pussy|queer.*|rape.*|rapist.*|raping|retard.*|semen|sex|sexed|sexes|shit.*|slut.*|spic|spics|suicid.*|tit|tits|titty|vagina.*|whore.*|nazi.*|orgasm.*|erotic.*|nipple.*|incest.*|molest.*)$/;

/** How hard a letter is to place, for judging what a half-written line has left. */
const HARD: Record<string, number> = { q: 2.6, z: 1.9, x: 1.8, j: 1.9, v: 0.9, k: 0.7, w: 0.65, b: 0.55, f: 0.6, g: 0.5, p: 0.5, y: 0.45, c: 0.5, m: 0.45, u: 0.4, h: 0.35, d: 0.3, l: 0.3, n: 0.25, r: 0.25, s: 0.2, t: 0.2, o: 0.3, i: 0.35, a: 0.25, e: 0.2 };

const WORD = 0.55;
const PRICE = 0.6;
const READ = 2;
const CLOSE = 3;
const MOST_WORDS = 2600;
const LANES = 5;
const PER_LANE = 6;
const BITS = 5;
let GUARD = 0;
for (let i = 0; i < PER_LANE; i++) GUARD |= 1 << (i * BITS + BITS - 1);

export type Word = { readonly text: string; readonly cost: number; readonly beats: number; readonly uses: readonly (readonly [number, number])[]; readonly vowel: boolean; readonly rhyme: number; readonly onset: number; readonly light: boolean };

/**
 * The engine's grammar, held to more: a poem has thousands of lines to choose from, so a noun that wants its "the", two
 * nouns in a row, and a line that stops on a preposition all cost extra here.
 */
function strict() {
  const { states, tags, next, cost, end, sound } = tables();
  const more = cost.slice();
  states.forEach((state, s) => {
    const stage = state.split('|')[1] ?? '';
    const waiting = stage.startsWith('d') || stage === 'j';
    // "the so land": a "so" or a "very" between an article and its noun has to have its adjective.
    if (waiting) more[s * tags + TAGS.rd!]! += 3;
    if (!waiting) more[s * tags + TAGS.n!]! += stage === 'n' ? 0.7 : 0.55;
    if (stage === 'n') for (const tag of ['p', 'm']) more[s * tags + TAGS[tag]!]! += 0.4;
  });
  return { states, tags, next, cost: more, end, sound };
}

export class Verse {
  readonly #m: Magna;
  readonly #sounds: Sounds;
  readonly #alpha: Uint32Array;
  constructor(m: Magna, sounds: Sounds) {
    this.#m = m;
    this.#sounds = sounds;
    // The sound file goes by A to Z; the engine's own numbers do not.
    this.#alpha = m.book.alpha;
  }

  /** The words that a title's lines can use. */
  given(text: string): Given {
    const letters = lettersOf(text);
    const count = new Map<string, number>();
    for (const c of letters) count.set(c, (count.get(c) ?? 0) + 1);
    const words: Word[] = [];
    const { book } = this.#m;
    const { stress, beat, rhyme, onset } = this.#sounds;
    for (let i = 0; i < beat.length; i++) {
      if (!beat[i]) continue;
      const id = this.#alpha[i]!;
      const length = book.off[id + 1]! - book.off[id]!;
      if (book.tier[id]! > 0 || length > letters.length || book.price[id]! > 110) continue;
      const word = this.#m.word(id);
      if ((length === 1 && word !== 'a' && word !== 'i') || NOT_IN_VERSE.has(word) || RUDE.test(word)) continue;
      const left = new Map(count);
      let fits = true;
      for (const c of word) {
        const n = left.get(c) ?? 0;
        if (n === 0) { fits = false; break; }
        left.set(c, n - 1);
      }
      if (!fits) continue;
      words.push({
        text: word, beats: beat[i]!, rhyme: rhyme[i]!, onset: onset[i]!, vowel: vowel(word), light: LIGHT.has(word),
        cost: WORD + (PRICE * book.price[id]!) / 20 + (length === 1 ? 0.35 : length === 2 ? 0.2 : 0), uses: book.uses[book.use[id]!]!,
      });
    }
    // The best known of them are enough, and read better.
    words.sort((a, b) => a.cost - b.cost);
    return { letters, words: words.slice(0, MOST_WORDS), stress };
  }
}

/** Everything about a title that its lines share. Plain data, so that several workers can write from it at once. */
export type Given = { readonly letters: string; readonly words: readonly Word[]; readonly stress: readonly string[] };

export const lettersOf = (text: string): string => text.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');

/** How many syllables a line of so many letters has: an even number, at about three letters each. */
export const beatsOf = (letters: number): number => Math.max(4, Math.min(14, 2 * Math.round(letters / 6.1)));

type Grammar = ReturnType<typeof strict>;
let grammar: Grammar | null = null;

/** One line in the making, kept with the others in columns. */
class Pool {
  size = 0;
  readonly lanes: Int32Array;
  readonly state: Uint16Array;
  readonly cost: Float32Array;
  readonly guess: Float32Array;
  readonly word: Int32Array;
  readonly before: Int32Array;
  constructor(most: number) {
    this.lanes = new Int32Array(most * LANES);
    this.state = new Uint16Array(most);
    this.cost = new Float32Array(most);
    this.guess = new Float32Array(most);
    this.word = new Int32Array(most);
    this.before = new Int32Array(most);
  }
}

export class Title {
  readonly letters: string;
  /** How many syllables a line has. */
  readonly beats: number;
  readonly words: readonly Word[];
  readonly #lane: Int32Array;
  readonly #all = new Int32Array(LANES);
  readonly #hard: Float32Array;
  readonly #syllables: Uint8Array;
  /** What each word costs in the meter at an even place and at an odd one. */
  readonly #meter: readonly Float32Array[];
  readonly #same = new Map<string, number[]>();
  readonly #g: Grammar;
  /** How hard the letter in each slot of a lane is. */
  readonly #hardOf = new Float32Array(LANES * PER_LANE);

  constructor({ letters, words, stress }: Given) {
    this.letters = letters;
    this.words = words;
    this.#g = grammar ??= strict();
    this.beats = beatsOf(letters.length);
    // The rarest letters first, in five lanes of six.
    const order = [...new Set(letters)].sort((a, b) => HARD[b]! - HARD[a]!);
    const place = new Map(order.map((c, i) => [c, i]));
    order.forEach((c, i) => { this.#hardOf[i] = HARD[c]!; });
    const pack = (text: string, into: Int32Array, at: number) => {
      for (const c of text) {
        const p = place.get(c)!;
        into[at + Math.floor(p / PER_LANE)]! += 1 << ((p % PER_LANE) * BITS);
      }
    };
    pack(letters, this.#all, 0);
    this.#lane = new Int32Array(words.length * LANES);
    this.#hard = new Float32Array(words.length);
    this.#syllables = new Uint8Array(words.length);
    const even = new Float32Array(words.length);
    const odd = new Float32Array(words.length);
    words.forEach((word, i) => {
      pack(word.text, this.#lane, i * LANES);
      for (const c of word.text) this.#hard[i]! += HARD[c]!;
      const says = stress[word.beats]!;
      this.#syllables[i] = says.length;
      for (const start of [0, 1]) {
        let cost = 0;
        for (let k = 0; k < says.length; k++) {
          const strong = (start + k) % 2 === 1;
          if (says.length === 1) cost += strong ? (word.light ? 0.55 : 0) : word.light ? 0 : 0.45;
          else if (says[k] === '1') cost += strong ? 0 : 6;
          else if (says[k] === '2') cost += strong ? 0 : 0.9;
          else cost += strong ? 0.5 : 0;
        }
        (start ? odd : even)[i] = cost;
      }
      const key = this.#lane.subarray(i * LANES, i * LANES + LANES).join();
      const same = this.#same.get(key);
      if (same) same.push(i);
      else this.#same.set(key, [i]);
    });
    this.#meter = [even, odd];
  }

  /** The words a line could end on, by rhyme, the likeliest rhymes first. */
  rhymes(): Ending[][] {
    const by = new Map<number, Ending[]>();
    this.words.forEach((word, i) => {
      const n = this.#syllables[i]!;
      // The last syllable has to carry the last beat.
      const start = (this.beats - n) % 2;
      if (!word.rhyme || NOT_AT_THE_END.has(word.text) || word.text.length < 3 || this.#meter[start < 0 ? 0 : start]![i]! > 1.2) return;
      const list = by.get(word.rhyme) ?? [];
      list.push({ word: word.text, rhyme: word.rhyme, onset: word.onset, cost: word.cost + (word.light ? 1 : 0) });
      by.set(word.rhyme, list);
    });
    const out: Ending[][] = [];
    for (const list of by.values()) {
      list.sort((a, b) => a.cost - b.cost);
      if (list.some((e) => e.onset !== list[0]!.onset)) out.push(list);
    }
    const second = (list: Ending[]) => list[0]!.cost + list.find((e) => e.onset !== list[0]!.onset)!.cost;
    return out.sort((a, b) => second(a) - second(b));
  }

  /** The best lines that end on a word. `width` is how many go on side by side. */
  lines(ending: string, most: number, width = 500, noise = 0, random: () => number = Math.random): Line[] {
    const { words } = this;
    const last = words.findIndex((w) => w.text === ending);
    if (last < 0) return [];
    const { next, cost: steps, end, sound, tags } = this.#g;
    const lane = this.#lane;
    const syllables = this.#syllables;
    const room = this.beats - syllables[last]!;
    const start = new Int32Array(LANES);
    for (let l = 0; l < LANES; l++) start[l] = this.#all[l]! - lane[last * LANES + l]!;
    const perBeat = (this.letters.length - ending.length) / room;

    // The words that still fit once the ending is taken, and a little chance, so that asking again says something else.
    const fit: number[] = [];
    for (let i = 0; i < words.length; i++) {
      let ok = i !== last;
      for (let l = 0; l < LANES && ok; l++) if ((((start[l]! | GUARD) - lane[i * LANES + l]!) & GUARD) !== GUARD) ok = false;
      if (ok) fit.push(i);
    }
    const chance = new Float32Array(words.length);
    if (noise) for (const i of fit) chance[i] = noise * random() * (words[i]!.light ? 0.3 : 1);

    // How well a state of the grammar can go on to the last word and stop there.
    const closes = new Float32Array(end.length).fill(99);
    for (let s = 0; s < end.length; s++) {
      if (sound[s] && (sound[s] === 2) !== words[last]!.vowel) continue;
      for (const [tag, extra] of words[last]!.uses) {
        const c = CLOSE * (steps[s * tags + tag]! + extra + end[next[s * tags + tag]!]!);
        if (c < closes[s]!) closes[s] = c;
      }
    }

    // A pool for each number of syllables said so far.
    const pools = Array.from({ length: room + 1 }, () => new Pool(width * 6));
    const first = pools[0]!;
    first.lanes.set(start, 0);
    first.before[0] = -1;
    first.word[0] = -1;
    first.size = 1;
    const back: { pool: Pool; order: Int32Array }[] = [];
    const seen = new Set<string>();
    for (let at = 0; at <= room; at++) {
      const pool = pools[at]!;
      // Only the best go on, and only one of those that have said the same words and left off the same way.
      const order = Int32Array.from({ length: pool.size }, (_, i) => i).sort((a, b) => pool.guess[a]! - pool.guess[b]!);
      back.push({ pool, order });
      if (at === room) break;
      seen.clear();
      let going = 0;
      const strong = at % 2;
      const meter = this.#meter[strong]!;
      for (let o = 0; o < order.length && going < width; o++) {
        const s = order[o]!;
        const base = s * LANES;
        const key = `${pool.lanes[base]},${pool.lanes[base + 1]},${pool.lanes[base + 2]},${pool.lanes[base + 3]},${pool.state[s]}`;
        if (seen.has(key)) continue;
        seen.add(key);
        going++;
        const state = pool.state[s]!;
        const [l0, l1, l2, l3, l4] = [pool.lanes[base]! | GUARD, pool.lanes[base + 1]! | GUARD, pool.lanes[base + 2]! | GUARD, pool.lanes[base + 3]! | GUARD, pool.lanes[base + 4]! | GUARD];
        const wants = sound[state]!;
        const row = state * tags;
        const say = (i: number) => {
          const w = i * LANES;
          if (((l0 - lane[w]!) & (l1 - lane[w + 1]!) & (l2 - lane[w + 2]!) & (l3 - lane[w + 3]!) & (l4 - lane[w + 4]!) & GUARD) !== GUARD) return;
          const then = at + syllables[i]!;
          if (then > room) return;
          const word = words[i]!;
          if (wants && (wants === 2) !== word.vowel) return;
          const beats = meter[i]!;
          if (beats > 3) return;
          const into = pools[then]!;
          const more = pool.cost[s]! + word.cost + beats + chance[i]!;
          for (const [tag, extra] of word.uses) {
            const read = steps[row + tag]! + extra;
            if (read > 3) continue;
            const goes = next[row + tag]!;
            const total = more + READ * read;
            const left = room - then;
            let guess = total;
            if (left > 0) {
              let hard = 0;
              let letters = 0;
              for (let l = 0; l < LANES; l++) {
                let v = (pool.lanes[base + l]! - lane[w + l]!) | 0;
                while (v) { const p = 31 - Math.clz32(v & -v); const slot = Math.floor(p / BITS); const n = (v >>> (slot * BITS)) & 31; letters += n; hard += n * hardOf[l * PER_LANE + slot]!; v &= ~(31 << (slot * BITS)); }
              }
              if (letters < left * 1 || letters > left * 5.5) continue;
              guess += 1.1 * hard + 0.9 * Math.abs(letters / left - perBeat) * Math.sqrt(left) + left * 0.4;
            } else {
              guess = total + closes[goes]!;
              if (closes[goes]! > 8) continue;
              for (let l = 0; l < LANES; l++) if (pool.lanes[base + l] !== lane[w + l]) return;
            }
            // Where the pool is full, the worst makes room.
            let slot = into.size;
            if (slot === into.state.length) {
              slot = this.#squeeze(into, width * 2);
            }
            for (let l = 0; l < LANES; l++) into.lanes[slot * LANES + l] = pool.lanes[base + l]! - lane[w + l]!;
            into.state[slot] = goes;
            into.cost[slot] = total;
            into.guess[slot] = guess;
            into.word[slot] = i;
            into.before[slot] = at * 1e6 + s;
            into.size = slot + 1;
          }
        };
        const hardOf = this.#hardOf;
        if (room - at <= 3) {
          // Near the end only the words that use up what is left will do.
          const whole = this.#same.get(`${pool.lanes.subarray(base, base + LANES).join()}`);
          if (whole) for (const i of whole) if (syllables[i] === room - at) say(i);
        }
        for (const i of fit) if (at + syllables[i]! < room) say(i);
      }
    }
    // Read each finished line back from its last word.
    const out: Line[] = [];
    const told = new Set<string>();
    const { pool, order } = back[room]!;
    for (const s of order) {
      const said: number[] = [];
      let i = s;
      let p = pool;
      for (;;) {
        const word = p.word[i]!;
        if (word < 0) break;
        said.push(word);
        const link = p.before[i]!;
        const at = Math.floor(link / 1e6);
        i = link % 1e6;
        p = pools[at]!;
      }
      said.reverse();
      said.push(last);
      const key = [...said].sort((a, b) => a - b).join();
      if (told.has(key) || new Set(said).size < said.length - 1) continue;
      told.add(key);
      out.push({ words: said.map((w) => words[w]!.text), cost: pool.guess[s]! + words[last]!.cost, rhyme: words[last]!.rhyme });
      if (out.length >= most) break;
    }
    return out;
  }

  /** Drops all but the best of a full pool. */
  #squeeze(pool: Pool, keep: number): number {
    const order = Int32Array.from({ length: pool.size }, (_, i) => i).sort((a, b) => pool.guess[a]! - pool.guess[b]!).subarray(0, keep).sort();
    order.forEach((from, to) => {
      if (from === to) return;
      pool.lanes.copyWithin(to * LANES, from * LANES, from * LANES + LANES);
      pool.state[to] = pool.state[from]!;
      pool.cost[to] = pool.cost[from]!;
      pool.guess[to] = pool.guess[from]!;
      pool.word[to] = pool.word[from]!;
      pool.before[to] = pool.before[from]!;
    });
    pool.size = order.length;
    return order.length;
  }
}
