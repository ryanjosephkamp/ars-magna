import { useEffect, useMemo, useRef, useState } from 'react';

import { useCopy } from '../../lib/useCopy.ts';
import { Press, Room, TextLine } from '../Room.tsx';
import { handOver } from '../save.ts';
import { beatsOf, lettersOf, type Line } from './lines.ts';
import { Moving } from './Moving.tsx';
import { picture } from './picture.ts';
import { SCHEMES } from './poem.ts';
import { more, rhymer, write, type Draft } from './writer.ts';

const START = 'Washington crossing the Delaware';
const FEWEST = 12;
const MOST = 44;
const FEET: Record<number, string> = { 2: 'dimeter', 3: 'trimeter', 4: 'tetrameter', 5: 'pentameter', 6: 'hexameter', 7: 'heptameter' };

type Poem = readonly (readonly string[])[];

/** A line as it is printed: "i" is "I", and the first letter is a capital. */
const printed = (words: readonly string[]): string => {
  const text = words.map((w) => (w === 'i' ? 'I' : w)).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const sorted = (text: string) => [...lettersOf(text)].sort().join('');
const wordsOf = (line: string) => line.toLowerCase().match(/[a-z]+/g) ?? [];

function fromAddress(): { title: string; poem: Poem } {
  const params = new URLSearchParams(location.hash.slice(1));
  const title = params.get('t') ?? START;
  const lines = (params.get('l') ?? '').split('/').filter((line) => line && sorted(line) === sorted(title));
  const scheme = Object.values(SCHEMES).find((s) => s.replaceAll(' ', '').length === lines.length);
  let at = 0;
  return { title, poem: scheme ? scheme.split(' ').map((stanza) => lines.slice(at, (at += stanza.length))) : [] };
}

/** The scheme's letter for each line, stanza by stanza. */
const schemeOf = (poem: Poem): string[] => Object.values(SCHEMES).find((s) => s.split(' ').map((x) => x.length).join() === poem.map((x) => x.length).join())?.split(' ') ?? [];

export function Sonnet() {
  const [given] = useState(fromAddress);
  const [title, setTitle] = useState(given.title);
  const [poem, setPoem] = useState<Poem>(given.poem);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failed, setFailed] = useState(false);
  const [color, setColor] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { copied, copy } = useCopy();
  const head = useRef<HTMLHeadingElement>(null);
  const seed = useRef(0);
  /** The title the lines on the page are for. */
  const [of, setOf] = useState(given.title);
  const shared = useRef(given.poem.length > 0);

  const letters = lettersOf(title).length;
  const fits = letters >= FEWEST && letters <= MOST;
  const busy = draft !== null && !draft.done;

  const begin = (text: string) => {
    setFailed(false);
    setOpen(null);
    write(text, seed.current, (next) => {
      setDraft(next);
      if (next.poem.length > 0) {
        setOf(text);
        setPoem(next.poem.map((stanza) => stanza.map((line) => printed(line.words))));
      } else if (next.done) {
        setOf(text);
        setPoem([]);
      }
    }).catch(() => setFailed(true));
  };

  useEffect(() => {
    if (shared.current && title === given.title) return;
    shared.current = false;
    if (!fits) return;
    const timer = setTimeout(() => {
      seed.current = 0;
      begin(title);
    }, 500);
    return () => clearTimeout(timer);
  }, [title, fits, given.title]);

  useEffect(() => {
    if (busy || poem.length === 0 || of !== title) return;
    const params = new URLSearchParams({ t: title, l: poem.flat().map((line) => line.toLowerCase()).join('/') });
    history.replaceState(null, '', `#${params}`);
  }, [poem, busy, title, of]);

  const swap = (at: string, line: string) => {
    const [s, l] = at.split('.').map(Number);
    setPoem(poem.map((stanza, i) => (i === s ? stanza.map((old, j) => (j === l ? line : old)) : stanza)));
    setOpen(null);
  };
  const longest = Math.max(12, ...poem.flat().map((line) => line.length));
  const beats = beatsOf(lettersOf(of).length);
  const scheme = schemeOf(poem);
  const text = `${of}\n\n${poem.map((stanza) => stanza.join('\n')).join('\n\n')}\n`;
  const stale = of !== title || !fits;

  return (
    <Room name="Sonnet" lead="Give it a title. It writes fourteen lines that rhyme and keep the beat, and every one is an anagram of the title.">
      <div className="mx-auto max-w-3xl px-6 pt-8">
        <TextLine label="Title" value={title} onChange={setTitle} placeholder="A title or a name" size="text-2xl/[1.5] sm:text-3xl/[1.4]" />
        <p className="mt-2 min-h-5 text-sm text-ink-faint tabular-nums" aria-live="polite">
          {failed
            ? 'The dictionary did not arrive. Check the connection and reload.'
            : letters < FEWEST
              ? `${letters} letters. A line needs at least ${FEWEST}.`
              : letters > MOST
                ? `${letters} letters. A line can have ${MOST} at most.`
                : busy
                  ? draft.tried < draft.of
                    ? `Trying line endings: ${draft.tried} of ${draft.of}`
                    : 'Going over the best lines again'
                  : draft?.done && poem.length === 0
                    ? 'These letters make no two lines that rhyme. Try another title.'
                    : poem.length > 0
                      ? `${letters} letters a line, in iambic ${FEET[beats / 2] ?? 'verse'}, rhymed ${scheme.join(' ')}`
                      : 'Opening the dictionary'}
        </p>

        <article className={`@container mt-10 min-h-[30rem] transition-opacity duration-200 ${stale && poem.length > 0 ? 'opacity-40' : ''}`}>
          {poem.length > 0 && (
            <h2 ref={head} className="font-display text-3xl tracking-tight text-ink sm:text-4xl">
              {of}
            </h2>
          )}
          <div className="font-display mt-6 space-y-6 text-ink" style={{ fontSize: `clamp(1.02rem, ${(100 / (longest * 0.49)).toFixed(2)}cqi, 1.65rem)` }}>
            {poem.map((stanza, s) => (
              <div key={s}>
                {stanza.map((line, l) => {
                  const at = `${s}.${l}`;
                  return (
                    <div key={at}>
                      <button
                        type="button"
                        aria-expanded={open === at}
                        disabled={busy || stale}
                        onClick={() => setOpen(open === at ? null : at)}
                        className={`-mx-2 block w-[calc(100%+1rem)] cursor-pointer rounded-[3px] px-2 py-[0.28em] text-left leading-[1.35] transition-colors duration-150 disabled:cursor-default ${open === at ? 'bg-accent-wash' : 'enabled:hover:bg-sunken'}`}
                      >
                        <Moving text={line} title={of} color={color} wait={(s * 4 + l) * 45} source={head} />
                      </button>
                      {open === at && <Swap title={of} line={line} poem={poem} partner={partnerOf(poem, scheme, s, l)} draft={draft} onPick={(next) => swap(at, next)} />}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </article>

        {poem.length > 0 && (
          <>
            <p className="mt-6 text-sm text-ink-faint">Touch a line to change it.</p>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Press main disabled={busy || !fits} onClick={() => { seed.current = 1 + Math.floor(Math.random() * 1e6); shared.current = false; begin(title); }}>
                Write another
              </Press>
              <Press pressed={color} onClick={() => setColor(!color)}>Color the letters</Press>
              <Press disabled={busy} onClick={() => void copy('link', location.href)}>{copied === 'link' ? 'Copied' : 'Copy link'}</Press>
              <Press disabled={busy} onClick={() => void copy('text', text)}>{copied === 'text' ? 'Copied' : 'Copy the poem'}</Press>
              <Press
                disabled={busy || saving}
                onClick={() => {
                  setSaving(true);
                  void picture(of, poem)
                    .then((blob) => blob && handOver(blob, `${of.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`))
                    .finally(() => setSaving(false));
                }}
              >
                {saving ? 'Drawing…' : 'Save a picture'}
              </Press>
            </div>
          </>
        )}

        <section className="mt-16 max-w-prose space-y-3 text-sm text-ink-soft">
          <h2 className="font-display text-2xl text-ink">How it writes</h2>
          <p>
            In 1936 David Shulman wrote a sonnet about a painting, and every line of it is an anagram of “Washington crossing the Delaware.” This page does the same with any title, in your
            browser.
          </p>
          <p>
            It chooses a line’s last word first, for the rhyme. Then it says the rest a word at a time, hundreds of lines side by side, and keeps the ones that follow the grammar, fall on the beat,
            and can still use up every letter. The stresses and rhymes come from the CMU Pronouncing Dictionary.
          </p>
          <p>The letters, the beat, and the rhymes are checked. The sense is up to you: change any line that says nothing to you.</p>
        </section>
      </div>
    </Room>
  );
}

/** The line this one has to rhyme with. */
function partnerOf(poem: Poem, scheme: readonly string[], s: number, l: number): string {
  const letter = scheme[s]?.[l];
  for (let i = 0; i < poem.length; i++) for (let j = 0; j < poem[i]!.length; j++) if ((i !== s || j !== l) && scheme[i]?.[j] === letter) return poem[i]![j]!;
  return '';
}

const lastOf = (line: string) => wordsOf(line).at(-1) ?? '';

function Swap({ title, line, poem, partner, draft, onPick }: { title: string; line: string; poem: Poem; partner: string; draft: Draft | null; onPick: (line: string) => void }) {
  const [extra, setExtra] = useState<readonly Line[]>([]);
  const [looking, setLooking] = useState(true);
  const [own, setOwn] = useState('');
  const [shown, setShown] = useState(6);
  const mate = lastOf(partner);

  useEffect(() => {
    let live = true;
    void more(title, lastOf(line), new Set([mate]), (lines) => live && setExtra((was) => [...was, ...lines])).finally(() => live && setLooking(false));
    return () => {
      live = false;
    };
  }, [title, line, mate]);

  const options = useMemo(() => {
    const here = new Set(poem.flat().map((l) => l.toLowerCase()));
    const rhymes = draft ? rhymer(draft.rhymes) : null;
    const all = [...extra, ...(draft ? [...draft.found.values()].flatMap((by) => [...by.values()].flat()).filter((l) => rhymes?.(l.words.at(-1)!, mate)) : [])];
    const seen = new Set<string>();
    // The best first, but no last word twice before the others have had a turn.
    const turn = new Map<string, number>();
    return all
      .sort((a, b) => a.cost - b.cost)
      .filter((l) => {
        const said = l.words.join(' ');
        if (here.has(said) || seen.has(said)) return false;
        seen.add(said);
        return true;
      })
      .map((l) => {
        const word = l.words.at(-1)!;
        const n = turn.get(word) ?? 0;
        turn.set(word, n + 1);
        return { text: printed(l.words), cost: l.cost + n * 0.8 };
      })
      .sort((a, b) => a.cost - b.cost);
  }, [extra, draft, poem, mate]);

  const left = [...lettersOf(title)];
  const over: string[] = [];
  for (const c of lettersOf(own)) {
    const i = left.indexOf(c);
    if (i >= 0) left.splice(i, 1);
    else over.push(c);
  }
  const whole = own && left.length === 0 && over.length === 0;
  return (
    <div className="mt-1 mb-4 border-l-2 border-accent pl-4 font-sans">
      <ul>
        {options.slice(0, shown).map(({ text }) => (
          <li key={text}>
            <button type="button" onClick={() => onPick(text)} className="font-display min-h-11 w-full cursor-pointer py-1.5 text-left text-lg/snug text-ink-soft transition-colors duration-150 hover:text-accent">
              {text}
            </button>
          </li>
        ))}
      </ul>
      {options.length === 0 && <p className="py-2 text-sm text-ink-faint">{looking ? 'Looking for other lines…' : 'No other line fits here.'}</p>}
      {options.length > shown && (
        <button type="button" onClick={() => setShown(shown + 8)} className="min-h-11 cursor-pointer text-sm text-ink-soft underline decoration-rule-strong underline-offset-4 hover:text-accent">
          More lines
        </button>
      )}
      <div className="mt-3">
        <TextLine label={`Your own line${mate ? `, to rhyme with “${mate}”` : ''}`} value={own} onChange={setOwn} placeholder="Type it here" size="text-xl/[1.5]" />
        <div className="mt-2 flex min-h-11 items-center justify-between gap-4">
          <p className="font-display text-base tracking-[0.12em] text-ink-soft" aria-live="polite">
            {over.length > 0 ? <span className="text-accent">{over.join('')} not in the title</span> : whole ? 'Every letter used' : left.sort().join('')}
          </p>
          {whole && <Press main onClick={() => onPick(printed(wordsOf(own)))}>Use it</Press>}
        </div>
      </div>
      <a href={`/strands#${new URLSearchParams({ t: title, a: line.toLowerCase() })}`} className="inline-flex min-h-11 items-center text-sm text-ink-soft underline decoration-rule-strong underline-offset-4 hover:text-accent">
        Follow this line’s letters from the title
      </a>
    </div>
  );
}
