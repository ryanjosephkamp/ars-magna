import { foldText } from './ledger.ts';

/** What is free once some of an anagram's words are taken back: the text's letters that the other words do not use. */
export type Freed = {
  readonly left: string;
  /** Letters the words that stay need and the text has not got. While there are any, more words have to go. */
  readonly over: string;
};

export function freed(letters: string, words: readonly string[], taken: ReadonlySet<number>): Freed {
  const left = [...letters];
  let over = '';
  words.forEach((word, i) => {
    if (taken.has(i)) return;
    for (const c of foldText(word).letters) {
      const at = left.indexOf(c);
      if (at < 0) over += c;
      else left.splice(at, 1);
    }
  });
  return { left: left.join(''), over };
}

/** The single words that, taken back, leave the rest fitting the text, the ones that change the fewest letters first. */
export function mends(letters: string, words: readonly string[]): number[] {
  return words
    .map((word, i) => ({ i, long: word.length, ...freed(letters, words, new Set([i])) }))
    .filter((f) => f.over === '' && f.left.length > 0)
    .sort((a, b) => a.long - b.long)
    .map((f) => f.i);
}

/** The words with the taken ones replaced, where the first of them stood. */
export function put(words: readonly string[], taken: ReadonlySet<number>, instead: readonly string[]): string[] {
  const first = Math.min(...taken);
  return words.flatMap((word, i) => (i === first ? instead : taken.has(i) ? [] : [word]));
}
