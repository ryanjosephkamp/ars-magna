/**
 * The site's own server: votes, promotions, and the check before them.
 *
 * A build made with `VITE_SERVER=off` has none. It sends nothing anywhere: what a reader votes for or promotes stays in
 * their browser, on top of the last counts the repository holds, and the pages say so.
 */
import { promotionKey } from './votes/core.ts';

export const HAS_SERVER = import.meta.env.VITE_SERVER !== 'off';

const VOTES = 'ars-magna:own-votes';
const PROMOTIONS = 'ars-magna:own-promotions';

function kept(name: string): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(name) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function keep(name: string, key: string, on: boolean): void {
  const list = kept(name).filter((k) => k !== key);
  try {
    localStorage.setItem(name, JSON.stringify(on ? [...list, key] : list));
  } catch {
    // Without storage a vote lasts as long as the page.
  }
}

let snapshot: Promise<Record<string, number>> | null = null;
const counts = (): Promise<Record<string, number>> =>
  (snapshot ??= fetch('/counts.json')
    .then((r) => (r.ok ? (r.json() as Promise<{ votes: Record<string, number> }>) : { votes: {} }))
    .then((body) => body.votes)
    .catch((): Record<string, number> => ({})));

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

async function own(path: string, init?: RequestInit): Promise<Response> {
  const url = new URL(path, location.origin);
  const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  const on = body['on'] === true;
  switch (url.pathname) {
    case '/api/votes': {
      const mine = kept(VOTES);
      const all = { ...(await counts()) };
      for (const id of mine) all[id] = (all[id] ?? 0) + 1;
      return json({ open: true, counts: all, mine });
    }
    case '/api/vote': {
      const id = String(body['hit_id']);
      keep(VOTES, id, on);
      return json({ on, count: ((await counts())[id] ?? 0) + (on ? 1 : 0) });
    }
    case '/api/promotions': {
      const letters = url.searchParams.get('letters') ?? '';
      const mine = kept(PROMOTIONS).filter((key) => key.startsWith(`${letters}:`));
      return json({ open: true, counts: Object.fromEntries(mine.map((key) => [key, 1])), mine });
    }
    case '/api/promote': {
      const words = (body['words'] as string[] | undefined) ?? [];
      const key = promotionKey(words);
      keep(PROMOTIONS, key, on);
      return json({ key, on, count: on ? 1 : 0 });
    }
  }
  return new Response('', { status: 404 });
}

/** Asks the site's server, or this browser in a build without one. */
export function ask(path: string, init?: RequestInit): Promise<Response> {
  return HAS_SERVER ? fetch(path, init) : own(path, init);
}

