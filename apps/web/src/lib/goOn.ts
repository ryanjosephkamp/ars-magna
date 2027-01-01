import { foldText } from './ledger.ts';

/**
 * Where a half-built anagram stands: the words already in it, the start of the one being typed, and the characters of
 * the text that the words have not used. Null when a word uses something the text has not got.
 */
export function goOn(letters: string, anagram: string): { readonly said: readonly string[]; readonly begun: string; readonly left: string } | null {
  const said = anagram.split(/\s+/).filter(Boolean);
  const begun = /\s$/.test(anagram) ? '' : foldText(said.pop() ?? '').letters;
  const left = [...letters];
  for (const c of foldText(said.join(' ')).letters) {
    const i = left.indexOf(c);
    if (i < 0) return null;
    left.splice(i, 1);
  }
  return { said, begun, left: left.join('') };
}
