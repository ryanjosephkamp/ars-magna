import { useEffect, useState } from 'react';
import { ArsMagnaClient, DEFAULT_QUERY, type Query } from '@ars-magna/engine';

let shared: Promise<ArsMagnaClient> | null = null;

/** The page's engine, started once. Null until its words have arrived; `failed` says they did not. */
export function useClient(): { client: ArsMagnaClient | null; failed: boolean } {
  const [state, setState] = useState<{ client: ArsMagnaClient | null; failed: boolean }>({ client: null, failed: false });
  useEffect(() => {
    let live = true;
    shared ??= ArsMagnaClient.create();
    shared.then(
      (client) => live && setState({ client, failed: client.status.state === 'failed' }),
      () => live && setState({ client: null, failed: true }),
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}

export type Answer = {
  /** The text the answer is for. */
  readonly text: string;
  /** How many anagrams it has, as the engine writes a total; null until counted. */
  readonly total: string | null;
  readonly rows: readonly (readonly string[])[];
  readonly done: boolean;
};

const NONE: Answer = { text: '', total: null, rows: [], done: true };

/** The first `first` anagrams of a text, best first, asked for a moment after the typing stops. */
export function useAnagrams(client: ArsMagnaClient | null, text: string, first: number, settings: Partial<Query> = {}): Answer {
  const [answer, setAnswer] = useState<Answer>(NONE);
  const key = JSON.stringify(settings);
  useEffect(() => {
    if (!client) return;
    if (!/[a-z]/i.test(text)) {
      client.cancel();
      setAnswer({ ...NONE, text });
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      let total: string | null = null;
      const rows: (readonly string[])[] = [];
      const query: Query = { ...DEFAULT_QUERY, ...(JSON.parse(key) as Partial<Query>), input: text };
      client.solve(
        query,
        {
          onCount(count) {
            total = count;
            if (live) setAnswer((was) => (was.text === text ? { ...was, total } : was));
          },
          onBatch(offset, batch, done) {
            if (offset !== rows.length) return;
            rows.push(...batch);
            if (live) setAnswer({ text, total, rows: rows.slice(), done });
          },
          onDone() {
            if (live) setAnswer({ text, total, rows: rows.slice(), done: true });
          },
          onError() {
            if (live) setAnswer({ text, total: null, rows: [], done: true });
          },
        },
        first,
      );
    }, 160);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, text, first, key]);
  return answer;
}
