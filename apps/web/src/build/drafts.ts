import type { Pair } from './useHistory.ts';

const KEY = 'ars-magna:drafts';
const MOST = 200;
/** Drafts are kept in this browser and go nowhere else. */
export function readDrafts(): Pair[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(all) ? all.filter((d): d is Pair => typeof d?.text === 'string' && typeof d?.anagram === 'string').slice(0, MOST) : [];
  } catch {
    return [];
  }
}
export function writeDrafts(drafts: readonly Pair[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(drafts.slice(0, MOST)));
    return true;
  } catch {
    return false;
  }
}
