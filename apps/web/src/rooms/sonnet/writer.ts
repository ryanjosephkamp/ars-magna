/** Writes a poem with several workers at once: many last words are tried, the best pairs are kept, and those are gone over again. */
import { pairUp, stanzas, type Found } from './poem.ts';
import type { Ending, Line } from './lines.ts';
import type { Job, Read, Reply } from './protocol.ts';

export type Draft = {
  readonly poem: readonly (readonly Line[])[];
  readonly found: Found;
  readonly rhymes: Read['rhymes'];
  /** How many last words have been tried, of how many. */
  readonly tried: number;
  readonly of: number;
  readonly done: boolean;
};

/** How many last words a poem is chosen from, and how many lines go on side by side: first quickly, then with care. */
const ENDINGS = 84;
const QUICK = 140;
const CAREFUL = 480;

class Hand {
  readonly #worker = new Worker(new URL('./sonnet.worker.ts', import.meta.url), { type: 'module' });
  readonly #waiting = new Map<number, (reply: Reply) => void>();
  #last = 0;
  constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      this.#waiting.get(data.id)?.(data);
      this.#waiting.delete(data.id);
    };
    this.#worker.onerror = () => {
      for (const [id, then] of this.#waiting) then({ id, failed: 'the page stopped writing' });
      this.#waiting.clear();
    };
  }
  ask(job: Job): Promise<Reply> {
    const id = ++this.#last;
    this.#worker.postMessage({ id, job });
    return new Promise((then, fail) => this.#waiting.set(id, (reply) => ('failed' in reply ? fail(new Error(reply.failed)) : then(reply))));
  }
}

const hands: Hand[] = [];
let run = 0;
/** What the workers hold now. */
let held: { text: string; read: Read; ready: Promise<unknown> } | null = null;

async function hold(text: string): Promise<{ read: Read; ready: Promise<unknown> }> {
  if (held?.text === text) return held;
  if (hands.length === 0) {
    const many = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < many; i++) hands.push(new Hand());
  }
  held = null;
  const reply = await hands[0]!.ask({ k: 'title', text });
  if (!('read' in reply)) throw new Error('no title');
  const { read } = reply;
  held = { text, read, ready: Promise.all(hands.slice(1).map((hand) => hand.ask({ k: 'given', given: read.given }))) };
  return held;
}

/** Gives each worker its next job as it finishes the last; stops when `on` says so. */
async function share<T>(items: readonly T[], on: () => boolean, work: (hand: Hand, item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    hands.map(async (hand) => {
      while (next < items.length && on()) await work(hand, items[next++]!);
    }),
  );
}

/** Whether two last words rhyme and are not only the same sound over again. */
export function rhymer(rhymes: Read['rhymes']): (a: string, b: string) => boolean {
  const of = new Map<string, Ending>(rhymes.flat().map((e) => [e.word, e]));
  return (a, b) => {
    const [x, y] = [of.get(a), of.get(b)];
    return !!x && !!y && x.rhyme === y.rhyme && x.onset !== y.onset;
  };
}

/** Writes a poem for a title. A newer call stops an older one. */
export async function write(text: string, seed: number, tell: (draft: Draft) => void): Promise<void> {
  const mine = ++run;
  const on = () => mine === run;
  const { read } = await hold(text);
  if (!on()) return;
  const { rhymes } = read;

  // The likeliest rhymes, and with a seed a few from farther down, so that another poem has other rhymes.
  const noise = seed ? 1.6 : 0;
  let x = seed;
  const random = () => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return x / 0x7fffffff;
  };
  const chosen = rhymes
    .map((list, i) => ({ list, rank: i + (seed ? random() * 34 : 0) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 34);
  const endings: Ending[] = [];
  for (let k = 0; k < 6 && endings.length < ENDINGS; k++) for (const { list } of chosen) if (list[k] && endings.length < ENDINGS) endings.push(list[k]!);

  const found = new Map<number, Map<string, readonly Line[]>>();
  const rhyme = rhymer(rhymes);
  let tried = 0;
  const draft = (done: boolean): Draft => ({ poem: stanzas(pairUp(found, 7, rhyme)), found, rhymes, tried, of: endings.length, done });
  const add = (ending: string, lines: readonly Line[]) => {
    if (lines.length === 0) return;
    const by = found.get(lines[0]!.rhyme) ?? new Map<string, readonly Line[]>();
    by.set(ending, lines);
    found.set(lines[0]!.rhyme, by);
  };
  const lines = async (hand: Hand, ending: string, width: number, again: number) => {
    const reply = await hand.ask({ k: 'lines', ending, most: 12, width, noise: again, seed: seed + 1 });
    return 'lines' in reply ? reply.lines : [];
  };

  tell(draft(false));
  // The first worker begins while the others are still being told the words.
  const half = Math.floor(endings.length / 2);
  await hands[0]!.ask({ k: 'given', given: read.given });
  await share(endings, on, async (hand, { word }) => {
    if (hand !== hands[0]) await held?.ready;
    if (!on()) return;
    add(word, await lines(hand, word, QUICK, noise));
    tried++;
    if (on() && (tried % 6 === 0 || tried === half)) tell(tried === half ? draft(false) : { ...draft(false), poem: [] });
  });
  if (!on()) return;
  // Then the lines that were kept are written again with more care.
  const kept = draft(false);
  await share(kept.poem.flat(), on, async (hand, line) => {
    const word = line.words[line.words.length - 1]!;
    const better = await lines(hand, word, CAREFUL, noise);
    if (better[0] && better[0].cost <= line.cost) add(word, better);
  });
  if (on()) tell(draft(true));
}

/** More lines that rhyme with a word, for the title in hand. */
export async function more(text: string, rhymeWith: string, not: ReadonlySet<string>, tell: (line: readonly Line[]) => void): Promise<void> {
  const { read, ready } = await hold(text);
  await ready;
  const list = read.rhymes.find((l) => l.some((e) => e.word === rhymeWith));
  if (!list) return;
  await share(list.filter((e) => !not.has(e.word)).slice(0, 12), () => true, async (hand, { word }) => {
    const reply = await hand.ask({ k: 'lines', ending: word, most: 6, width: CAREFUL, noise: 0, seed: 1 });
    if ('lines' in reply && reply.lines.length > 0) tell(reply.lines);
  });
}
