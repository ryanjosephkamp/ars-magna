/**
 * Worker-side logic, with the worker globals injected.
 *
 * Kept free of `self` / `postMessage` references so it can be driven directly
 * from a test with a fake port — testing a real Worker means a browser, and the
 * interesting logic here (paging, error mapping, stale-request handling) has
 * nothing to do with threads.
 */
import { Magna, QuestionError, question, type Best, type Count, type Question } from './magna.ts';
import { CLASSES, type ClassName, type Manifest, type ManifestFile, type Query, type Request, type Response, type RowTag, type Tier } from './protocol.ts';
import { bestOrder } from './wordOrder.ts';
import { foldWords, normalizeLetters } from './fold.ts';
import { readForms } from './dictForms.ts';
import { lettersOf, readInput, readItems, SELF } from './readings.ts';

export { readForms };

export type Port = {
  post(message: Response): void;
};

export type CoreOptions = {
  /** The engine itself, for a caller that has it already; the worker fetches it. */
  wasmInput?: BufferSource | WebAssembly.Module;
  fetchImpl?: typeof fetch;
};

const CACHE_NAME = 'ars-magna-dict-v1';

/** The most counting one query may ask for: about 40 letters' worth, or a second on a laptop. */
const DEFAULT_MAX_NODES = 50_000_000;
/** What one of those is worth in additions. */
const ADDITIONS = 400;
/** The most numbers a count holds at once, eight bytes each. */
const POINTS = 1.5e7;
/** How many of the answers that read best are found and put first. */
const RANKED = 2000;
/** The longest the worker goes without looking for a newer request, in milliseconds. */
const BREATH = 12;
/** After this long, the search for the best answers gives what it has. */
const LATE = 3500;
/** How many of the text's characters one query may read as letters. */
const LEET_CHARACTERS = 3;

/** Fetch through the Cache Storage API when available.
 *
 *  Artifact filenames carry a content hash, so a cached entry can never be
 *  stale — a rebuilt dictionary is a different URL. That makes the cache a pure
 *  win and lets the app work offline after one visit. */
async function fetchOne(url: string, fetchImpl: typeof fetch): Promise<ArrayBuffer> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(url);
      if (hit) return await hit.arrayBuffer();

      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`);
      await cache.put(url, response.clone());
      return await response.arrayBuffer();
    } catch (error) {
      // A failed request must not be swallowed as "Cache Storage is missing" —
      // that would silently fall through to a second identical request.
      if (error instanceof Error && error.message.includes('-> HTTP')) throw error;
      // Cache Storage is unavailable in some private-browsing modes; fall
      // through to a plain fetch rather than failing the load.
    }
  }
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`);
  return await response.arrayBuffer();
}

/**
 * The manifest, from the network first so a rebuilt dictionary is picked up on
 * the next load, and from Cache Storage when the network cannot be reached.
 * It is the one dictionary file whose name carries no hash, so the artifacts'
 * cache-first rule cannot apply to it; with no stored copy the engine could
 * not start offline, though every artifact the manifest names was cached. An
 * answer from the host that is not OK still fails the load, as it always has.
 */
export async function fetchManifest<T = Manifest>(url: string, fetchImpl: typeof fetch): Promise<T> {
  let response: globalThis.Response;
  try {
    response = await fetchImpl(url);
  } catch (error) {
    if (typeof caches !== 'undefined') {
      try {
        const cached = await (await caches.open(CACHE_NAME)).match(url);
        if (cached) return (await cached.json()) as T;
      } catch {
        // No Cache Storage here; the network's error is the one to report.
      }
    }
    throw error;
  }
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`);
  if (typeof caches !== 'undefined') {
    try {
      await (await caches.open(CACHE_NAME)).put(url, response.clone());
    } catch {
      // Cache Storage is unavailable in some private-browsing modes; the load goes on.
    }
  }
  return (await response.json()) as T;
}

/**
 * Fetch an artifact, preferring the pre-compressed sibling.
 *
 * The dictionary is `application/octet-stream`, which Cloudflare will not
 * compress on the fly, so the plain `.bin` crosses the wire at full size — 2.1
 * MB of the 2.4 MB first load. The build already emits a `.br` next to every
 * artifact, and the host serves it with `Content-Encoding: br`, so the browser
 * decodes it transparently and this gets the same bytes for a third of the
 * transfer.
 *
 * `Content-Encoding` is the one part of this that depends on the host being
 * configured correctly, and getting it wrong yields undecoded brotli rather
 * than an error — the engine would then fail deep inside `Dict::decode` with
 * something unreadable. So the decoded length is checked against the manifest,
 * and anything unexpected falls back to the uncompressed URL. A slow load beats
 * a corrupt one.
 */
export async function fetchArtifact(
  baseUrl: string,
  file: Pick<ManifestFile, 'name' | 'bytes' | 'brotliBytes'>,
  fetchImpl: typeof fetch,
): Promise<ArrayBuffer> {
  const plain = `${baseUrl}/${file.name}`;

  if (file.brotliBytes !== undefined) {
    const compressed = `${plain}.br`;
    try {
      const bytes = await fetchOne(compressed, fetchImpl);
      if (bytes.byteLength === file.bytes) return bytes;

      // Either the host served brotli without saying so, or a cache entry from
      // a host that used to. Drop it so the next visit does not repeat this.
      if (typeof caches !== 'undefined') {
        try {
          await (await caches.open(CACHE_NAME)).delete(compressed);
        } catch {
          // Nothing to clean up; the fallback below is what matters.
        }
      }
    } catch {
      // No sibling deployed, or the request failed. Fall back.
    }
  }

  return await fetchOne(plain, fetchImpl);
}

/** One reading of the text, and its question. Without leet there is one: the text as typed. */
type Piece = {
  readonly q: Question;
  readonly reading: readonly { readonly ch: string; readonly letter: string; readonly count: number }[];
  count: Count;
};

/**
 * One query's answers as one list: the ones that read best, in that order, and then all the others as they are filed.
 * Every answer has one place in it, so page 40,000 and result 8,000,000 are found without going through the ones before.
 */
type Session = {
  readonly id: number;
  readonly pieces: readonly Piece[];
  /** How many answers there are, or null when that is not known exactly. */
  readonly total: bigint | null;
  readonly ranked: { readonly piece: number; readonly ids: readonly number[] }[];
  /** Where the ranked ones are filed, counted over the pieces, lowest first. */
  readonly places: readonly bigint[];
  /** Where each piece's answers start. */
  readonly starts: readonly bigint[];
};

class Superseded extends Error {
  constructor() {
    super('search cancelled: a newer query replaced it');
  }
}

/** Lets the worker hear what has arrived in the meantime. */
const breathe = (() => {
  if (typeof MessageChannel === 'undefined' || typeof (globalThis as { setImmediate?: unknown }).setImmediate === 'function') {
    return () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  const channel = new MessageChannel();
  const waiting: (() => void)[] = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  return () => new Promise<void>((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(0);
  });
})();

/** Three figures and zeros, from a logarithm. */
function rounded(log10: number): string {
  const power = Math.floor(log10);
  const lead = Math.round(10 ** (log10 - power + 2));
  return power < 2 ? String(Math.round(10 ** log10)) : String(BigInt(lead) * 10n ** BigInt(power - 2));
}

class LoadError extends Error {
  readonly code: 'BAD_ARTIFACT' | 'WASM_INIT';

  constructor(code: LoadError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** Fetches the dictionary and the engine, and starts the engine on it. */
export async function loadMagna(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
  wasmInput?: BufferSource | WebAssembly.Module,
): Promise<{ engine: Magna; manifest: Manifest; dict: Uint8Array }> {
  const manifest = await fetchManifest(`${baseUrl}/manifest.json`, fetchImpl);
  const { full, tiers, classes, reading } = manifest.files;
  if (!full || !tiers) throw new LoadError('BAD_ARTIFACT', 'manifest is missing the full or tiers artifact');
  // The terms of the classes travel in their own artifact, which the build
  // emits only once a class file has a term; a manifest without one is a
  // dictionary of words alone.
  const [dictBytes, tierBytes, classBytes, readingBytes, wasm] = await Promise.all([
    fetchArtifact(baseUrl, full, fetchImpl),
    fetchArtifact(baseUrl, tiers, fetchImpl),
    classes ? fetchArtifact(baseUrl, classes, fetchImpl) : null,
    reading ? fetchArtifact(baseUrl, reading, fetchImpl) : null,
    wasmInput ?? fetchOne(new URL('./magna.wasm', import.meta.url).href, fetchImpl),
  ]);
  const dict = new Uint8Array(dictBytes);
  const bytes = (buffer: ArrayBuffer | null) => (buffer ? new Uint8Array(buffer) : null);
  try {
    const engine = await Magna.load(wasm, dict, new Uint8Array(tierBytes), bytes(classBytes), bytes(readingBytes));
    return { engine, manifest, dict };
  } catch (error) {
    throw new LoadError('WASM_INIT', error instanceof Error ? error.message : 'WebAssembly failed to start');
  }
}

export class EngineCore {
  #port: Port;
  #options: CoreOptions;
  #engine: Magna | null = null;
  #manifest: Manifest | null = null;
  #session: Session | null = null;
  /** The dictionary load under way, which every other request waits for. */
  #loading: Promise<void> | null = null;
  /** The work under way that uses the engine's memory; one piece of it at a time. */
  #busy: Promise<void> | null = null;
  /** The newest query and the newest count; older ones stop where they are. */
  #wantedQuery = 0;
  #wantedCount = 0;

  constructor(port: Port, options: CoreOptions = {}) {
    this.#port = port;
    this.#options = options;
  }

  async handle(request: Request): Promise<void> {
    if (request.k === 'solve') {
      this.#wantedQuery = request.id;
      this.#wantedCount = 0;
      this.#port.post({ k: 'heard', id: request.id });
    } else if (request.k === 'count') this.#wantedCount = request.id;
    else if (request.k === 'stop') {
      this.#wantedQuery = 0;
      this.#wantedCount = 0;
      return;
    }
    // A worker that replaces a killed one is sent its dictionary and the next
    // request back to back, and the load awaits the network and the cache, so
    // the request would arrive to no engine and fail with "engine is not
    // initialized". It waits for the load instead; requests keep their order.
    if (request.k !== 'init' && this.#loading) await this.#loading;
    try {
      switch (request.k) {
        case 'init': {
          const loading = this.#init(request.id, request.baseUrl);
          this.#loading = loading.catch(() => {});
          return await loading;
        }
        case 'solve':
          return await this.#alone(() => this.#solve(request.id, request.query, request.first, request.maxNodes));
        case 'page':
          return await this.#alone(() => this.#page(request.offset, request.len));
        case 'count':
          return await this.#alone(() => this.#count(request.id, request.query, request.maxNodes));
        case 'collect':
          return await this.#alone(() => this.#collect(request.id, request.limit));
        case 'random':
          return await this.#alone(() => this.#random(request.id, request.index));
        case 'next':
          return await this.#alone(() => this.#next(request.id, request.query, request.limit));
        case 'finish':
          return await this.#alone(() => this.#finish(request.id, request.query, request.limit));
        case 'under':
          return await this.#alone(() => this.#under(request.id, request.query, request.path));
        case 'places':
          return await this.#alone(() => this.#places(request.id, request.query, request.at));
        case 'place':
          return await this.#alone(() => this.#place(request.id, request.query, request.words));
        case 'spellings':
          return this.#spellings(request.id, request.word, request.tier);
        case 'lookup':
          return this.#lookup(request.id, request.word, request.tier, request.classes ?? []);
        case 'masks':
          return this.#masks(request.id, request.words);
        case 'zipf':
          return this.#zipf(request.id, request.words);
      }
    } catch (error) {
      // A query that a newer one replaced has nobody waiting for it; anything else asked for is told.
      if (error instanceof Superseded && request.k === 'solve') return;
      this.#fail(request.id, error);
    }
  }

  /** One piece of work at a time in the engine's memory, in the order they came. */
  async #alone(work: () => Promise<void>): Promise<void> {
    while (this.#busy) await this.#busy;
    const done = work();
    this.#busy = done.catch(() => {}).then(() => {
      this.#busy = null;
    });
    await done;
  }

  /** Runs work that pauses, listening for newer requests as it goes. */
  async #run<T>(work: Generator<number, T>, stale: () => boolean): Promise<T> {
    let since = performance.now();
    for (;;) {
      const step = work.next();
      if (step.done) return step.value;
      if (performance.now() - since > BREATH) {
        await breathe();
        if (stale()) throw new Superseded();
        since = performance.now();
      }
    }
  }

  #fail(id: number, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    // The Rust layer reports these as plain messages; map them to codes the UI
    // can attach to the right control rather than showing a global banner.
    const code = /not in this dictionary tier/.test(message)
      ? 'UNKNOWN_WORD'
      : /does not fit in the input letters/.test(message)
        ? 'NOT_A_SUBSET'
        : /appears more than 127 times/.test(message)
          ? 'TOO_MANY_REPEATS'
          : /more than six different digits and symbols/.test(message)
            ? 'TOO_MANY_CHARACTERS'
            : /numerals/.test(message)
              ? 'TOO_MANY_NUMERALS'
              : /HTTP|fetch|network/i.test(message)
                ? 'FETCH_FAILED'
                : 'INTERNAL';
    this.#port.post({ k: 'error', id, code, message });
  }

  async #init(id: number, baseUrl: string): Promise<void> {
    const started = performance.now();
    const fetchImpl = this.#options.fetchImpl ?? fetch;

    let loaded: Awaited<ReturnType<typeof loadMagna>>;
    try {
      loaded = await loadMagna(baseUrl, fetchImpl, this.#options.wasmInput);
    } catch (error) {
      if (!(error instanceof LoadError)) throw error;
      this.#port.post({ k: 'error', id, code: error.code, message: error.message });
      return;
    }
    const { engine, manifest, dict } = loaded;
    this.#engine = engine;
    this.#manifest = manifest;

    const termCounts = engine.classCounts();
    this.#port.post({
      k: 'ready',
      id,
      counts: manifest.counts,
      builtAt: manifest.builtAt,
      loadMs: Math.round(performance.now() - started),
      // The forms travel beside the letters: results stay [a-z]+, and the
      // page shows `don't` for `dont` from this list.
      forms: readForms(dict),
      classes: Object.fromEntries(CLASSES.map((name, i) => [name, termCounts[i] ?? 0])) as Record<ClassName, number>,
    });
  }

  #require(): Magna {
    if (!this.#engine) throw new Error('engine is not initialized');
    return this.#engine;
  }

  /**
   * The readings of a query, the text as typed first: every combination of each leet character as itself and as each of
   * its letters. Counts add up, and an answer carries the reading it was found under.
   */
  #pieces(query: Query): { pieces: Piece[]; leet: string[] } {
    const m = this.#require();
    const text = foldWords(query.input, query.reading).join(' ');
    const expand = readItems(text)
      .filter((item) => item.reading === SELF && query.leet.includes(item.key) && lettersOf(item.key).length > 0)
      .slice(0, LEET_CHARACTERS);
    let readings: Piece['reading'][number][][] = [[]];
    for (const { key, count } of expand) {
      readings = readings.flatMap((r) => [r, ...[...lettersOf(key)].map((letter) => [...r, { ch: key, letter, count }])]);
    }
    if (new Set(text.replace(/[a-z ]/g, '')).size > 6) throw new QuestionError('the text has more than six different digits and symbols');
    const kinds = CLASSES.reduce((bits, name, i) => bits | (query.classes.includes(name) ? 1 << i : 0), 0);
    const pieces = readings.map((reading) => ({
      reading,
      count: { kind: 'many' } as Count,
      q: question(m, {
        text: reading.length === 0 ? text : readInput(text, Object.fromEntries(reading.map((r) => [r.ch, r.letter]))),
        tier: query.tier,
        kinds,
        min: query.minWordLen,
        max: query.maxWords >= 64 ? 0 : Math.max(1, query.maxWords),
        include: query.mustInclude.map((word) => normalizeLetters(word)),
        exclude: query.mustExclude.map((word) => normalizeLetters(word)),
      }),
    }));
    return { pieces, leet: expand.map((item) => item.key) };
  }

  async #countPieces(pieces: readonly Piece[], maxNodes: number, stale: () => boolean): Promise<void> {
    for (const piece of pieces) piece.count = await this.#run(piece.q.counting(maxNodes * ADDITIONS, POINTS), stale);
  }

  /** The pieces' counts together: exact when all of them are, else an estimate or a floor. */
  static total(pieces: readonly Piece[]): { text: string; exact: bigint | null } {
    let exact = 0n;
    let about = 0;
    let many = false;
    for (const { count } of pieces) {
      if (count.kind === 'exact') exact += count.n;
      else if (count.kind === 'about') about += 10 ** (count.log10 - 200);
      else many = true;
    }
    if (many) return { text: `>${exact}`, exact: null };
    if (about === 0) return { text: String(exact), exact };
    return { text: `~${rounded(Math.log10(about + Number(exact) * 1e-200) + 200)}`, exact: null };
  }

  async #solve(id: number, query: Query, first: number, maxNodes = DEFAULT_MAX_NODES): Promise<void> {
    const stale = () => this.#wantedQuery !== id;
    if (stale()) throw new Superseded();
    const started = performance.now();
    this.#session = null;

    // The words go over with single spaces between them, since the engine needs to know what the text's own words are:
    // the text is never its own result. The reader's fixed readings are applied first (`$` as s, a character left out).
    const { pieces, leet } = this.#pieces(query);
    const candidates = pieces.reduce((n, p) => n + p.q.candidates(), 0);

    // The total goes out before any row does: it takes milliseconds where finding the best rows takes a moment longer.
    await this.#countPieces(pieces, maxNodes, stale);
    const { text, exact } = EngineCore.total(pieces);
    const tell = (total: string) =>
      this.#port.post({
        k: 'count',
        id,
        total,
        candidates,
        textLeftOut: pieces.some((p) => p.q.ownDropped),
        unused: [...pieces[0]!.q.unused()].filter((c) => !leet.includes(c)).join(''),
        leet,
      });
    if (!text.startsWith('>')) tell(text);

    const late = () => performance.now() - started > (maxNodes < DEFAULT_MAX_NODES ? LATE / 4 : LATE);
    const ranked: { piece: number; ids: readonly number[]; cost: number; place: bigint }[] = [];
    const starts: bigint[] = [];
    let start = 0n;
    for (const [i, piece] of pieces.entries()) {
      starts.push(start);
      const { count, q } = piece;
      if (count.kind === 'exact' && count.n === 0n) continue;
      for (const b of await this.#bestOf(q, stale, late)) {
        let place = -1n;
        if (exact !== null) {
          const at = await this.#placeOf(q, b.ids, stale);
          if (at === null) continue;
          place = start + at;
        }
        ranked.push({ piece: i, ids: b.ids, cost: b.cost, place });
      }
      if (count.kind === 'exact') start += count.n;
    }
    // Each piece's own answers are in their best order already; several pieces are put together by what they cost.
    if (pieces.length > 1) ranked.sort((a, b) => a.cost - b.cost);
    if (text.startsWith('>')) tell(`>${Math.max(Number(text.slice(1)), ranked.length)}`);
    this.#session = { id, pieces, total: exact, ranked, starts, places: ranked.map((r) => r.place).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) };

    await this.#emit(id, 0, first, stale);
    this.#port.post({ k: 'solved', id, stats: { candidates, elapsedMs: Math.round(performance.now() - started) } });
  }

  /** The best answers of one question. A text too long to hold at once is done in parts, and the parts put together. */
  async #bestOf(q: Question, stale: () => boolean, late: () => boolean, most = RANKED): Promise<readonly Best[]> {
    if (!q.tooLong) return await this.#run(q.best(most, undefined, late), stale);
    if (q.ask.max > 0 || q.kept.length > 0) return [];
    const words = q.ask.text.split(' ');
    const letters = words.length > 1 ? words : [...q.ask.text];
    const half = Math.ceil(letters.length / 2);
    const sides: (readonly Best[])[] = [];
    for (const part of [letters.slice(0, half), letters.slice(half)]) {
      const side = question(this.#require(), { ...q.ask, text: part.join(words.length > 1 ? ' ' : '') });
      sides.push(await this.#bestOf(side, stale, late, 400));
    }
    const [a, b] = sides as [readonly Best[], readonly Best[]];
    return a.slice(0, b.length).map((x, i) => ({ ids: [...x.ids, ...b[i]!.ids], cost: x.cost + b[i]!.cost, read: x.read + b[i]!.read }));
  }

  /** Counts a question again when the engine's memory has gone to another since. */
  async #ready(q: Question, stale: () => boolean): Promise<void> {
    if (!q.held) await this.#run(q.counting(DEFAULT_MAX_NODES * ADDITIONS, POINTS), stale);
  }

  async #placeOf(q: Question, ids: readonly number[], stale: () => boolean): Promise<bigint | null> {
    await this.#ready(q, stale);
    return q.placeOf(ids);
  }

  /**
   * A query's total alone. The list the reader is paging through is left as it was. `candidates` is reported as 0:
   * nothing here predicts a search.
   */
  async #count(id: number, query: Query, maxNodes = DEFAULT_MAX_NODES): Promise<void> {
    const stale = () => this.#wantedCount !== id;
    if (stale()) throw new Superseded();
    const { pieces, leet } = this.#pieces(query);
    await this.#countPieces(pieces, maxNodes, stale);
    // A count on its own reports no leet: what it counted is the query's own business.
    this.#port.post({
      k: 'count',
      id,
      total: EngineCore.total(pieces).text,
      candidates: 0,
      textLeftOut: pieces.some((p) => p.q.ownDropped),
      unused: [...pieces[0]!.q.unused()].filter((c) => !leet.includes(c)).join(''),
      leet: [...query.leet],
    });
  }

  async #page(offset: number, len: number): Promise<void> {
    const session = this.#session;
    // The query this page was for has been replaced, and its handlers with it.
    if (!session || session.id !== this.#wantedQuery) return;
    // Paging replies carry the *session* id, not the page request's: the client
    // keys results by query, and a page belongs to the query that produced it.
    await this.#emit(session.id, offset, len, () => this.#wantedQuery !== session.id);
  }

  /** Rows `offset` on, at most `len` of them. */
  async #rows(session: Session, offset: bigint, len: number, stale: () => boolean): Promise<{ rows: string[][]; tags?: (RowTag | null)[] }> {
    const { ranked, places, pieces, starts, total } = session;
    const out: { piece: number; ids: readonly number[] }[] = [];
    let at = offset;
    while (out.length < len && at < BigInt(ranked.length)) out.push(ranked[Number(at++)]!);
    if (total !== null && out.length < len && at < total) {
      // The place of the answer that is `rest` past the ranked ones: as many further on as there are ranked ones before it.
      const rest = at - BigInt(ranked.length);
      let lo = 0;
      let hi = places.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (places[mid]! - BigInt(mid) <= rest) lo = mid + 1;
        else hi = mid;
      }
      let place = rest + BigInt(lo);
      let next = lo;
      let piece = 0;
      while (piece + 1 < starts.length && starts[piece + 1]! <= place) piece++;
      for (; piece < pieces.length && out.length < len; piece++) {
        const { q, count } = pieces[piece]!;
        if (count.kind !== 'exact' || count.n === 0n) continue;
        await this.#ready(q, stale);
        for (let from = place - starts[piece]!; from < count.n && out.length < len; ) {
          const some = q.rows(from, Math.min(2000, len - out.length + 50));
          if (some.length === 0) break;
          for (const ids of some) {
            if (next < places.length && places[next] === place) next++;
            else if (out.length < len) out.push({ piece, ids: this.#inOrder(q, ids) });
            place++;
          }
          from += BigInt(some.length);
          await breathe();
          if (stale()) throw new Superseded();
        }
      }
    }
    const m = this.#require();
    const rows = out.map((r) => r.ids.map((id) => pieces[r.piece]!.q.word(id)));
    const tags = out.map((r, i) => this.#tag(m, pieces[r.piece]!, r.ids, rows[i]!));
    return tags.some((t) => t !== null) ? { rows, tags } : { rows };
  }

  /** The order that reads best: by the grammar, or for a long row by its parts of speech. */
  #inOrder(q: Question, ids: number[]): number[] {
    if (ids.length < 2) return ids;
    if (ids.length <= 9) return q.order(ids);
    const { pos } = this.#require().book;
    const row = ids.map((id) => q.word(id));
    const left = ids.slice();
    return bestOrder(row, ids.map((id) => pos[id]!)).map((word) => left.splice(left.findIndex((id) => q.word(id) === word), 1)[0]!);
  }

  /**
   * What a row carries beside its words: the class of each term, and each leet character written where its letter went,
   * which is the first word that still has one. Null for words alone under the text as typed.
   */
  #tag(m: Magna, piece: Piece, ids: readonly number[], words: readonly string[]): RowTag | null {
    const { kind } = m.book;
    if (piece.reading.length === 0 && ids.every((id) => kind[id] === 0 && id < m.book.size)) return null;
    const classes = ids.map((id): ClassName | null => {
      const bits = id >= m.book.size ? 1 : kind[id]! & piece.q.ask.kinds;
      return bits === 0 ? null : (CLASSES.find((_, i) => bits & (1 << i)) ?? null);
    });
    const written = words.slice();
    for (const { ch, letter, count } of piece.reading) {
      for (let n = 0; n < count; n++) {
        const w = written.findIndex((word) => word.includes(letter));
        if (w < 0) break;
        written[w] = written[w]!.replace(letter, ch);
        classes[w] = 'leet';
      }
    }
    return { classes, written, reading: Object.fromEntries(piece.reading.map((r) => [r.ch, r.letter])) };
  }

  async #emit(id: number, offset: number, len: number, stale: () => boolean): Promise<void> {
    const session = this.#session!;
    const { rows, tags } = await this.#rows(session, BigInt(offset), len, stale);
    // Without an exact count the list is the answers found, and the page says it is not all of them.
    const truncated = session.total === null;
    const done = BigInt(offset + rows.length) >= (session.total ?? BigInt(session.ranked.length)) || (rows.length < len && len > 0);
    this.#port.post(tags ? { k: 'batch', id, offset, rows, done, truncated, tags } : { k: 'batch', id, offset, rows, done, truncated });
  }

  /** One big run for export, in the list's own order. */
  async #collect(id: number, limit: number): Promise<void> {
    const session = this.#session;
    if (!session) throw new Error('no active query');
    const { rows, tags } = await this.#rows(session, 0n, limit, () => this.#session !== session);
    const complete = session.total !== null && BigInt(rows.length) === session.total;
    this.#port.post(tags ? { k: 'collected', id, rows, complete, tags } : { k: 'collected', id, rows, complete });
  }

  async #random(id: number, index: string): Promise<void> {
    const session = this.#session;
    if (!session) throw new Error('no active query');
    const { rows, tags } = await this.#rows(session, BigInt(index), 1, () => this.#session !== session);
    this.#port.post(
      tags ? { k: 'batch', id, offset: -1, rows, done: true, truncated: false, tags } : { k: 'batch', id, offset: -1, rows, done: true, truncated: false },
    );
  }

  async #next(id: number, query: Query, limit: number): Promise<void> {
    const m = this.#require();
    const { pieces } = this.#pieces({ ...query, leet: [] });
    const { q } = pieces[0]!;
    const never = () => false;
    await this.#countPieces(pieces, DEFAULT_MAX_NODES / 4, never);
    const found = q.next([]);
    if (!found) {
      // Too many to count: the words that fit, without how many ways go on from each.
      const words = q.fitting().sort((a, b) => a.price - b.price).slice(0, limit);
      this.#port.post({ k: 'next', id, ways: null, words: words.map((w) => ({ word: q.word(w.id), ways: '', price: w.price })) });
      return;
    }
    const words = found.words
      .map((w) => ({ word: q.word(w.id), ways: String(w.ways), price: m.priceOf(w.id) }))
      .sort((a, b) => a.price - b.price || b.word.length - a.word.length || (a.word < b.word ? -1 : 1));
    this.#port.post({ k: 'next', id, ways: String(found.left), words: words.slice(0, limit) });
  }

  /** The question being asked about level by level, kept so that the next level needs no counting. */
  #filed: { key: string; q: Question } | null = null;
  async #filedOf(query: Query): Promise<Question> {
    const key = JSON.stringify(query);
    if (this.#filed?.key === key && this.#filed.q.held) return this.#filed.q;
    const { pieces } = this.#pieces({ ...query, leet: [] });
    await this.#countPieces(pieces, DEFAULT_MAX_NODES * 40, () => false);
    const { q } = pieces[0]!;
    this.#filed = { key, q };
    return q;
  }

  async #under(id: number, query: Query, path: readonly number[]): Promise<void> {
    const q = await this.#filedOf(query);
    const words = q.under(path);
    this.#port.post({ k: 'under', id, words: words && words.map((w) => ({ id: w.id, word: q.word(w.id), at: String(w.at), ways: String(w.ways) })) });
  }

  async #places(id: number, query: Query, at: readonly string[]): Promise<void> {
    const q = await this.#filedOf(query);
    const rows = at.map((n) => {
      const ids = q.rows(BigInt(n), 1)[0];
      return ids ? q.order(ids).map((w) => q.word(w)) : [];
    });
    this.#port.post({ k: 'places', id, rows });
  }

  async #place(id: number, query: Query, words: readonly string[]): Promise<void> {
    const m = this.#require();
    const q = await this.#filedOf(query);
    const ids = words.map((w) => m.find(w));
    const at = ids.some((i) => i < 0) ? null : q.placeOf(ids);
    const path: number[] = [];
    // Down the index, one level at a time, to the words it is filed under.
    for (let level = at === null ? null : q.under(path); at !== null && level && level.length > 0; level = q.under(path)) {
      const under = level.find((w) => at >= w.at && at < w.at + w.ways);
      if (!under) break;
      path.push(under.id);
    }
    this.#port.post({ k: 'place', id, at: at === null ? null : String(at), path });
  }

  async #finish(id: number, query: Query, limit: number): Promise<void> {
    const started = performance.now();
    const { pieces } = this.#pieces({ ...query, leet: [] });
    const { q } = pieces[0]!;
    const found = await this.#bestOf(q, () => false, () => performance.now() - started > LATE / 2, limit);
    this.#port.post({ k: 'collected', id, rows: found.map((b) => b.ids.map((w) => q.word(w))), complete: false });
  }

  #spellings(id: number, word: string, tier: Tier): void {
    const m = this.#require();
    this.#port.post({ k: 'spellings', id, words: m.spellingsOf(normalizeLetters(word), tier) });
  }

  /**
   * Whether a word is in the tier, or is a term of one of the classes asked
   * for, and in the second case which class carries it: the first of the asked
   * classes in the table's order, as a row's tag names it.
   */
  #lookup(id: number, word: string, tier: Tier, classes: readonly ClassName[]): void {
    const m = this.#require();
    const at = m.find(normalizeLetters(word));
    const bits = at < 0 ? 0 : m.book.kind[at]!;
    const termClass = CLASSES.find((name, i) => classes.includes(name) && bits & (1 << i));
    const found = termClass !== undefined || (bits === 0 && m.inScope(at, tier, 0));
    this.#port.post(termClass ? { k: 'lookup', id, found, termClass } : { k: 'lookup', id, found });
  }

  /** Part-of-speech masks, so the interface can rank the alternate orderings
   *  by the same measure the worker used to pick the one it showed. */
  #masks(id: number, words: readonly string[]): void {
    const m = this.#require();
    this.#port.post({ k: 'masks', id, masks: words.map((word) => m.book.pos[m.find(word)] ?? 0) });
  }

  /** Each word's frequency byte: how common the dictionary says it is. */
  #zipf(id: number, words: readonly string[]): void {
    const m = this.#require();
    this.#port.post({ k: 'zipf', id, zipf: words.map((word) => m.book.zipf[m.find(word)] ?? 0) });
  }

  get manifest(): Manifest | null {
    return this.#manifest;
  }
}
