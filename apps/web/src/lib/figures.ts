/** Small sums behind the Words and Figures views of a search. */

/** A share of a whole, as people say it: "12%", "3.4%", "0.05%", "under 0.01%". */
export function share(part: bigint, whole: bigint): string {
  if (whole <= 0n || part <= 0n) return '0%';
  if (part >= whole) return '100%';
  const p = Number((part * 100_000_000n) / whole) / 1_000_000;
  if (p < 0.01) return 'under 0.01%';
  if (p > 99.9) return 'over 99.9%';
  return `${p >= 10 ? Math.round(p) === 100 ? '99.9' : Math.round(p) : +p.toPrecision(2)}%`;
}

/** How many anagrams have exactly each number of words, from how many have at most that many. */
export function byWords(atMost: readonly bigint[]): { words: number; count: bigint }[] {
  return atMost.map((n, i) => ({ words: i + 1, count: n - (i > 0 ? atMost[i - 1]! : 0n) }));
}

/**
 * What the words view's filter lets through. Plain letters match anywhere in a word; `?` stands for one letter and `*` for
 * any number, and then the pattern has to match all of it.
 */
export function wordFilter(typed: string): (word: string) => boolean {
  const t = typed.toLowerCase().replace(/[^a-z0-9$!@&?*]/g, '');
  if (!t) return () => true;
  if (!/[?*]/.test(t)) return (w) => w.includes(t);
  const whole = new RegExp(`^${[...t].map((c) => (c === '?' ? '.' : c === '*' ? '.*' : `\\${c}`.replace(/\\([a-z0-9@&!])/, '$1'))).join('')}$`);
  return (w) => whole.test(w);
}

/** A big count in a few characters: 940, 12K, 3.4M, and past a quadrillion as 2.2 × 10¹⁶ would be, 2.2e16. */
export function short(n: bigint): string {
  if (n < 10_000n) return n.toLocaleString('en-US');
  const units = ['K', 'M', 'B', 'T'];
  let v = Number(n);
  let k = -1;
  while (v >= 999.5 && k < units.length - 1) { v /= 1000; k++; }
  if (v >= 999.5) return Number(n).toExponential(1).replace('+', '');
  return `${v >= 100 ? Math.round(v) : +v.toPrecision(2)}${units[k]}`;
}

/** The text with one letter taken out: the last one like it, so what was typed first stays as it was. */
export function without(text: string, letter: string): string {
  const i = text.toLowerCase().lastIndexOf(letter);
  return i < 0 ? text : (text.slice(0, i) + text.slice(i + 1)).replace(/\s+/g, ' ').trim();
}
