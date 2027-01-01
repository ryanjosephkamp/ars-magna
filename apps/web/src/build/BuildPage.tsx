import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_QUERY, SELF, fullReading, isTextItself, readItems, type ClassName, type Reading, type Tier } from '@ars-magna/engine';

import { CheckToast } from '../components/CheckToast.tsx';
import { ReadingLines } from '../components/ReadingLines.tsx';
import { ClassPicker, TierPicker } from '../components/Controls.tsx';
import { SiteFooter } from '../components/SiteFooter.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { commonnessByWord, comparison, letterFigures, wordFigures, wordLengthRows } from '../lib/analysis.ts';
import { TEXT_ITSELF, lettersMatchLabel, wordsKnown, wordsKnownLabel, wordsOf } from '../lib/checks.ts';
import { buildFileStem, buildJson, buildTxt, download, type BuildReport } from '../lib/exporters.ts';
import { holdsLetter } from '../lib/letterChart.ts';
import { insertAt, ledger, lettersLine, readBack, verdict } from '../lib/ledger.ts';
import { readingOf } from '../lib/readingChoice.ts';
import { countLine, exportTotal } from '../lib/textCount.ts';
import { decodeBuild, syncBuildUrl } from '../lib/urlState.ts';
import { useDictionary } from '../state/useDictionary.ts';
import { usePass } from '../state/usePass.ts';
import { usePublishedHits } from '../state/usePublishedHits.ts';
import { useTextCounts } from '../state/useTextCount.ts';
import { Analysis } from './Analysis.tsx';
import { Drafts } from './Drafts.tsx';
import { Next } from './Next.tsx';
import { Picture } from './Picture.tsx';
import { Swap } from './Swap.tsx';
import { Submit } from './Submit.tsx';
import { Tray } from './Tray.tsx';
import { useHistory, type Pair } from './useHistory.ts';

const ISSUE_FORM = 'https://github.com/ryanjosephkamp/ars-magna/issues/new?template=submit-anagram.yml';

const TOOL = 'min-h-11 rounded-[10px] border border-rule bg-surface px-3.5 text-sm text-ink-soft transition-colors duration-150 hover:border-rule-strong hover:text-ink disabled:opacity-40 disabled:hover:border-rule disabled:hover:text-ink-soft sm:min-h-9';
const LABEL = 'text-[13px] font-semibold text-ink-soft';
/** A read-back line under a box: what was typed, in type, where single letters can be marked. */
const READ_BACK = 'font-display text-xl leading-snug break-words whitespace-pre-wrap text-ink-soft print:hidden';
/** The letter the reader has selected, wherever it is marked: the accent, and an underline that does not depend on colour. */
const MARKED = 'text-accent underline decoration-2 underline-offset-4';

const BOX =
  'font-display field-sizing-content min-h-[3.25rem] w-full resize-none border-0 border-b border-rule bg-transparent pb-2 text-3xl leading-tight text-ink outline-none transition-colors duration-150 placeholder:text-ink-faint focus:border-accent sm:text-4xl';

/**
 * Build an anagram: type a text, see its letters, type an anagram of it and
 * watch the letters run out, read the two checks, and send a good one to
 * Discover. Every figure here is set in type.
 */
export function BuildPage() {
  const id = useId();
  // The address is the source of truth on first paint, so a shared link opens
  // on exactly the check it was copied from, and a row's Build link arrives
  // with its text already in the box.
  const opened = useMemo(() => decodeBuild(window.location.hash), []);
  const [text, setText] = useState(opened.text);
  const [anagram, setAnagram] = useState(opened.anagram);
  const [tier, setTier] = useState<Tier>(opened.tier);
  // The term classes the checks admit beside the dictionary's words, and how
  // the text's digits and symbols are read: each a character of the text as
  // itself by default (the literal rule), which the ledger counts and an
  // anagram has to use, a letter where the reader reads one as a letter, or
  // left out. Build checks one anagram, so there is one reading at a time and
  // no both-ways leet choice; the lines under the box are the control.
  const [classes, setClasses] = useState<readonly ClassName[]>(opened.classes);
  const [reading, setReading] = useState<Reading>(opened.reading);
  const items = useMemo(() => readItems(text, reading), [text, reading]);
  const read = useCallback((char: string, value: string) => {
    const name = readingOf(value);
    setReading((current) => {
      const next = { ...current };
      if (name === SELF) delete next[char];
      else next[char] = name;
      return next;
    });
  }, []);
  const anagramRef = useRef<HTMLTextAreaElement>(null);
  /** Where the caret last was in the anagram box, for a letter pressed while the box is not focused. */
  const caret = useRef({ start: 0, end: 0 });
  /** Where to put the caret once a pressed letter is in, while the box keeps focus. */
  const pendingCaret = useRef<number | null>(null);

  const l = useMemo(() => ledger(text, anagram, reading), [text, anagram, reading]);
  // The letter selected in a chart, marked in both charts, the tray and both
  // read-back lines. It lapses when neither box has it any more.
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked !== null && l.tray.some((t) => t.letter === picked) ? picked : null;
  useEffect(() => {
    if (selected === null) return;
    const clear = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPicked(null);
    };
    document.addEventListener('keydown', clear);
    return () => document.removeEventListener('keydown', clear);
  }, [selected]);
  const marks = useMemo(() => readBack(text, anagram, reading), [text, anagram, reading]);
  const words = useMemo(() => wordsOf(anagram), [anagram]);
  const textWords = useMemo(() => wordsOf(text), [text]);
  const looked = useMemo(() => [...textWords, ...words], [textWords, words]);
  const dictionary = useDictionary(looked);
  const pass = usePass();
  const published = usePublishedHits(true, '');

  const known = wordsKnown(words, dictionary.standingOf, tier, classes);
  const knownLabel =
    words.length > 0 && dictionary.status.state === 'loading'
      ? 'Loading the dictionary…'
      : words.length > 0 && dictionary.status.state === 'failed'
        ? 'The dictionary did not load.'
        : wordsKnownLabel(known, tier, classes);
  const matchLabel = lettersMatchLabel(l);
  const checked = known.kind === 'known' || known.kind === 'unknown';
  // The class of each term that is not a word, keyed by the term, as a hit and
  // a promotion carry it: what the submission records beside the reading.
  const termClasses = useMemo(() => {
    const out: Record<string, ClassName> = {};
    for (const word of words) {
      const standing = dictionary.standingOf(word);
      if (standing?.tier === null && standing.termClass !== null) out[word] = standing.termClass;
    }
    return out;
  }, [words, dictionary]);

  const report = (): BuildReport => ({
    text,
    anagram,
    tier,
    reading: items.map((item) => ({ item: item.key, readAs: item.offered.find((o) => o.name === item.reading)?.text ?? item.reading, name: item.reading })),
    checks: { lettersMatch: matchLabel, wordsKnown: knownLabel },
    verdict: anagramVerdict,
    letters: { text: analysis.text.letters, anagram: analysis.anagram.letters },
    words: { text: analysis.text.words, anagram: analysis.anagram.words },
    skipped: { text: l.text.skipped, anagram: l.anagram.skipped },
    comparison: analysis.comparison,
    total: exportTotal(textCount),
    countNote: textCount.kind === 'too-long' ? countLine(textCount, tier) : null,
    wordLengths: analysis.lengths.rows,
    commonness: { text: analysis.text.commonness, anagram: analysis.anagram.commonness },
    byDictionary: counts,
    generatedAt: new Date(),
  });

  const exportAs = (format: 'txt' | 'json') => {
    const built = report();
    const body = format === 'txt' ? buildTxt(built) : buildJson(built);
    const type = format === 'txt' ? 'text/plain;charset=utf-8' : 'application/json;charset=utf-8';
    download(new Blob([body], { type }), `${buildFileStem(text)}.${format}`);
  };

  const remember = () => {
    const box = anagramRef.current;
    if (box) caret.current = { start: box.selectionStart, end: box.selectionEnd };
  };

  const insert = (letter: string) => {
    const box = anagramRef.current;
    const focused = box !== null && document.activeElement === box;
    const at = focused ? { start: box.selectionStart, end: box.selectionEnd } : caret.current;
    const next = insertAt(anagram, at.start, at.end, letter);
    caret.current = { start: next.caret, end: next.caret };
    pendingCaret.current = focused ? next.caret : null;
    setAnagram(next.value);
  };

  // A controlled box puts the caret at the end whenever its value is set, so a
  // letter pressed mid-word would send the next one to the end. Put it back.
  useLayoutEffect(() => {
    const box = anagramRef.current;
    if (box && pendingCaret.current !== null) box.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [anagram]);

  // How many anagrams the text itself has in each dictionary, the chosen one
  // first: the site's own number, in a worker of its own and within a time limit.
  const counts = useTextCounts(text, l.text.letters, tier, dictionary.status.state, reading, classes);
  const textCount = counts[tier];

  useEffect(() => syncBuildUrl({ text, anagram, tier, reading, classes }), [text, anagram, tier, reading, classes]);

  // Every figure the analysis shows, worked out once for the page and the
  // export: the page hands the dictionary's answers to the pure module.
  const analysis = useMemo(() => {
    const facts = (list: readonly string[]) => ({
      words: list,
      masks: list.map((word) => dictionary.factsOf(word)?.mask ?? 0),
      zipf: list.map((word) => dictionary.factsOf(word)?.zipf ?? 0),
      known: list.every((word) => dictionary.factsOf(word) !== undefined),
    });
    const left = facts(textWords);
    const right = facts(words);
    return {
      text: {
        letters: letterFigures(l.text.letters),
        words: wordFigures(left.words, left.masks, left.zipf),
        known: left.known,
        commonness: commonnessByWord(left.words, left.zipf),
      },
      anagram: {
        letters: letterFigures(l.anagram.letters),
        words: wordFigures(right.words, right.masks, right.zipf),
        known: right.known,
        commonness: commonnessByWord(right.words, right.zipf),
      },
      lengths: wordLengthRows(left.words, right.words),
      comparison:
        l.text.letters.length > 0 && l.anagram.letters.length > 0 ? comparison(left, right) : null,
    };
  }, [l, textWords, words, dictionary.factsOf]);

  const textLine = lettersLine(l.text);
  // The text's own words in any order, or a re-spacing of it, are the text, not
  // an anagram of it: the verdict line says so and no submission is offered. Nor
  // is one while `l.match` is false, which a character of the text as itself makes it.
  const itself = useMemo(() => isTextItself(text, anagram, reading), [text, anagram, reading]);
  const anagramVerdict = itself ? TEXT_ITSELF : verdict(l);
  const skippedInAnagram = l.anagram.skipped.length;

  const open = useCallback((pair: Pair) => {
    setText(pair.text);
    setAnagram(pair.anagram);
  }, []);
  const { undo, redo, canUndo, canRedo } = useHistory({ text, anagram }, open);

  // The words said in the order that reads best, by the search's own grammar.
  const [ordering, setOrdering] = useState<string | null>(null);
  const { finish, place } = dictionary;
  const order = async () => {
    const [row] = await finish({ ...DEFAULT_QUERY, input: [...words.join('')].join(' '), minWordLen: 1, tier, classes, mustInclude: words }, 1).catch(() => []);
    if (!row || [...row].sort().join() !== [...words].sort().join()) return setOrdering('That one can’t be put in order here.');
    // The words are put back as they were typed, only moved.
    const typed = anagram.split(/\s+/).filter(Boolean);
    const moved = row.map((word) => typed.splice(typed.findIndex((t) => wordsOf(t)[0] === word), 1)[0] ?? word).join(' ');
    if (moved === anagram.trim()) return setOrdering('It already reads best this way.');
    setOrdering(null);
    setAnagram(moved);
  };
  useEffect(() => setOrdering(null), [text, anagram]);

  // Its number in the full list of the text's anagrams, which is the same for any order of its words.
  const [number, setNumber] = useState<{ of: string; at: bigint } | null>(null);
  const listed = l.match && !itself && known.kind === 'known' && classes.length === 0 && dictionary.status.state === 'ready';
  const key = `${tier} ${l.text.letters} ${words.join(' ')}`;
  useEffect(() => {
    if (!listed) return;
    let live = true;
    place({ ...DEFAULT_QUERY, input: text, tier, reading }, words).then((found) => live && found && setNumber({ of: key, at: found.at }), () => {});
    return () => { live = false; };
  }, [listed, key, place]); // eslint-disable-line react-hooks/exhaustive-deps
  const links = new URLSearchParams({ t: text.trim(), a: anagram.trim() });

  return (
    <div className="min-h-dvh">
      <SiteHeader page="/build" />
      <main className="mx-auto max-w-3xl px-6 pt-16 pb-24 sm:pt-24">
        <header className="mb-12">
          <h1 className="headline text-ink">Build an anagram</h1>
          <p className="mt-2 max-w-prose text-sm text-ink-soft print:hidden">
            Type a text, then type an anagram of it. The page checks that every letter is used exactly once and that every
            word is in the dictionary you choose, and says which words can still go next.
          </p>
        </header>

        <section aria-label="Text" className="flex flex-col gap-2">
          <label htmlFor={`${id}-text`} className={LABEL}>
            Text
          </label>
          <textarea
            id={`${id}-text`}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Type anything"
            rows={1}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className={BOX}
          />
          {l.text.letters.length > 0 && (
            // The box itself cannot colour one letter, so the text is read back
            // beneath it, always, so selecting a letter never moves the page.
            <p className={READ_BACK} aria-hidden="true">
              {[...text].map((char, i) => (
                <span key={i} className={holdsLetter(char, selected) ? MARKED : undefined}>
                  {char}
                </span>
              ))}
            </p>
          )}
          <p className="font-mono text-xs text-ink-faint" aria-live="polite">
            {textLine || <span className="opacity-0">·</span>}
          </p>
          <ReadingLines items={items} className="print:hidden" onChange={read} />
        </section>

        <section aria-labelledby={`${id}-letters`} className="mt-8 flex flex-col gap-1.5 print:hidden">
          <h2 id={`${id}-letters`} className={LABEL}>
            Letters <span className="font-normal text-ink-faint">· tap one to add it</span>
          </h2>
          <Tray tray={l.tray} selected={selected} onInsert={insert} />
        </section>

        <section aria-label="Anagram" className="mt-8 flex flex-col gap-2">
          <label htmlFor={`${id}-anagram`} className={LABEL}>
            Anagram
          </label>
          <textarea
            ref={anagramRef}
            id={`${id}-anagram`}
            value={anagram}
            onChange={(event) => {
              setAnagram(event.target.value);
              caret.current = { start: event.target.selectionStart, end: event.target.selectionEnd };
            }}
            onSelect={remember}
            onKeyUp={remember}
            onClick={remember}
            placeholder="Its anagram"
            rows={1}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-describedby={`${id}-verdict`}
            className={BOX}
          />
          {anagram.trim().length > 0 && (
            // On paper the box above already shows the anagram, and the verdict
            // says in words what the red marks say here.
            <p className={READ_BACK} aria-hidden="true">
              {marks.map((m, i) => (
                <span key={i} className={holdsLetter(m.char, selected) ? MARKED : m.extra ? 'text-accent' : undefined}>
                  {m.char}
                </span>
              ))}
            </p>
          )}
          <p id={`${id}-verdict`} className={`font-mono text-xs ${l.match ? 'text-ink' : 'text-ink-soft'}`} aria-live="polite">
            {anagramVerdict || <span className="opacity-0">·</span>}
            {anagramVerdict && skippedInAnagram > 0 && (
              <span className="text-ink-faint">
                {' '}
                · {skippedInAnagram} {skippedInAnagram === 1 ? 'character' : 'characters'} skipped: {l.anagram.skipped.join(' ')}
              </span>
            )}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2 print:hidden">
            <button type="button" onClick={undo} disabled={!canUndo} className={TOOL}>Undo</button>
            <button type="button" onClick={redo} disabled={!canRedo} className={TOOL}>Redo</button>
            <button type="button" onClick={() => void order()} disabled={words.length < 2 || dictionary.status.state !== 'ready'} className={TOOL}>Best order</button>
            <button type="button" onClick={() => open({ text: anagram, anagram: text })} disabled={!anagram.trim()} className={TOOL}>Trade places</button>
            <button type="button" onClick={() => setAnagram('')} disabled={!anagram} className={TOOL}>Clear</button>
            {ordering && <span role="status" className="text-sm text-ink-soft">{ordering}</span>}
          </div>
        </section>

        <Swap letters={l.text.letters} anagram={anagram} match={l.match} tier={tier} classes={classes} dictionary={dictionary} label={LABEL} onChange={setAnagram} />

        {l.text.letters.length > 0 && !l.match && (
          <Next letters={l.text.letters} anagram={anagram} tier={tier} classes={classes} dictionary={dictionary} label={LABEL} onChange={setAnagram} />
        )}

        <section aria-label="Checks" className="mt-10 flex flex-col gap-5 border-t border-rule pt-6">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-5 self-start print:hidden">
            <TierPicker value={tier} counts={dictionary.status.state === 'ready' ? dictionary.status.counts : null} onChange={setTier} />
            <ClassPicker value={classes} counts={dictionary.termCounts} onChange={setClasses} />
          </div>
          <dl className="flex flex-col gap-2 text-sm" aria-live="polite">
            <div className="grid grid-cols-[8rem_1fr] items-baseline gap-4">
              <dt className="text-ink-soft">Letters match</dt>
              <dd className={`font-mono text-[13px] ${matchLabel === 'No' ? 'text-accent' : 'text-ink'}`}>{matchLabel}</dd>
            </div>
            <div className="grid grid-cols-[8rem_1fr] items-baseline gap-4">
              <dt className="text-ink-soft">Words known</dt>
              <dd className={`font-mono text-[13px] ${known.kind === 'unknown' ? 'text-accent' : 'text-ink'}`}>{knownLabel}</dd>
            </div>
            {listed && number?.of === key && (
              <div className="grid grid-cols-[8rem_1fr] items-baseline gap-4">
                <dt className="text-ink-soft">Its number</dt>
                <dd className="font-mono text-[13px] text-ink">
                  {(number.at + 1n).toLocaleString('en-US')}{/^\d+$/.test(exportTotal(textCount) ?? '') && ` of ${BigInt(exportTotal(textCount)!).toLocaleString('en-US')}`}, in dictionary order
                </dd>
              </div>
            )}
          </dl>
        </section>

        <Analysis
          text={analysis.text}
          anagram={analysis.anagram}
          comparison={analysis.comparison}
          tier={tier}
          counts={counts}
          lengths={analysis.lengths}
          typed={{ text, anagram, reading }}
          selected={selected}
          onSelect={setPicked}
        />

        {l.match && !itself && (
          <>
            <Picture text={text} anagram={anagram} reading={reading} label={LABEL} />
            <nav aria-label="Take it to a room" className="mt-8 flex flex-wrap items-center gap-2 print:hidden">
              <span className={`${LABEL} mr-1`}>Take it to</span>
              <a href={`/strands#${links}`} className={`${TOOL} inline-flex items-center`}>Strands</a>
              <a href={`/turnabout#${links}`} className={`${TOOL} inline-flex items-center`}>Turnabout</a>
              <a href={`/sonnet#${new URLSearchParams({ t: text.trim() })}`} className={`${TOOL} inline-flex items-center`}>Sonnet</a>
              <a href={`/every#${new URLSearchParams({ t: text.trim(), f: anagram.trim() })}`} className={`${TOOL} inline-flex items-center`}>Every One</a>
            </nav>
          </>
        )}
        <Drafts now={{ text, anagram }} label={LABEL} onOpen={open} />

        <div className="mt-6 flex flex-wrap items-end gap-x-8 gap-y-3 print:hidden">
          <div className="flex flex-col gap-1.5">
            <span className={LABEL}>Export</span>
            <div className="flex divide-x divide-rule overflow-hidden rounded-[10px] border border-rule bg-surface">
              {(['txt', 'json'] as const).map((format) => (
                <button
                  key={format}
                  type="button"
                  onClick={() => exportAs(format)}
                  aria-label={`Export the analysis as ${format.toUpperCase()}`}
                  className="px-2.5 py-1.5 font-mono text-[12.5px] font-semibold text-ink-soft transition-colors
                             duration-150 hover:bg-accent-wash hover:text-accent"
                >
                  {format}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="pb-1.5 text-sm text-ink-soft underline decoration-rule-strong underline-offset-4 transition-colors
                       duration-150 hover:text-accent hover:decoration-accent"
          >
            Print
          </button>
        </div>

        {l.match && !itself && (
          <Submit
            text={text}
            reading={fullReading(text, reading)}
            words={words}
            classes={termClasses}
            letters={l.text.letters.length}
            tierOf={dictionary.tierOf}
            standingOf={dictionary.standingOf}
            checked={checked && dictionary.status.state === 'ready'}
            published={published}
            pass={pass}
          />
        )}

        <p className="mt-12 max-w-prose text-sm text-ink-soft print:hidden">
          You can also send an anagram as{' '}
          <a
            href={ISSUE_FORM}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent"
          >
            a GitHub issue
          </a>
          .
        </p>

        <SiteFooter counts={dictionary.status.state === 'ready' ? dictionary.status.counts : null} />
      </main>

      <CheckToast pass={pass} />
    </div>
  );
}
