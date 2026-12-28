import { useState } from 'react';

import { useCopy } from '../../lib/useCopy.ts';
import { Press, Room, TextLine } from '../Room.tsx';
import { refused, type Line, type Refusal } from './seal.ts';
import { COVERS } from './texts.ts';
import { useOpen, useSeal } from './useSealer.ts';

const figures = (n: bigint) => n.toLocaleString('en-US');
const same = (lines: readonly Line[]) => lines.map((l) => l.words.join(' ')).join('\n');

function why(refusal: Refusal, reading: boolean): string {
  switch (refusal.why) {
    case 'room':
      return `This text holds a message about ${Math.max(5, Math.floor(100 / refusal.share / 5) * 5)}% as long. Say less, or add a line to the text.`;
    case 'message':
      return 'A message can have up to 24 words.';
    case 'long':
      return reading ? 'One of these lines is too long to have come from here.' : 'One of these words is too long to number its anagrams.';
    case 'letters':
      return reading ? 'There are not enough letters here to hold a message.' : 'Each line needs letters that make other words. Add to it.';
    case 'word':
      return `“${refusal.word}” is not one of the words these lines are made of.`;
    case 'nothing':
      return 'These lines say nothing. A word may be wrong, or the passphrase.';
  }
}

/** What arrived in the page's address, as someone's link carries it. */
const arrived = () => (new URLSearchParams(location.hash.slice(1)).get('r') ?? '').replaceAll('/', '\n');

export function Sealed() {
  const [came] = useState(arrived);
  const [text, setText] = useState<string>(COVERS[0].text);
  const [message, setMessage] = useState('meet me at noon');
  const [secret, setSecret] = useState('');
  const seal = useSeal(text, message, secret);
  const sealed = seal.answer && !refused(seal.answer) ? seal.answer : null;
  const { copied, copy } = useCopy();

  /** What the reader was given: the lines above, until something else is pasted. */
  const [given, setGiven] = useState<string | null>(came || null);
  const [key, setKey] = useState('');
  const lines = given ?? (sealed ? same(sealed.lines) : '');
  const open = useOpen(lines, key);
  const opened = open.answer && !refused(open.answer) ? open.answer : null;

  const mix = () =>
    setGiven(
      lines
        .split('\n')
        .map((line) => {
          const words = line.split(' ');
          for (let i = words.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [words[i], words[j]] = [words[j]!, words[i]!];
          }
          return words.join(' ');
        })
        .join('\n'),
    );

  const write = (
    <section key="write" aria-labelledby="write">
      <Heading id="write">Write</Heading>
      <Area label="A text anyone may see" value={text} onChange={setText} />
      <div className="mt-3 flex flex-wrap gap-2">
        {COVERS.map((cover) => (
          <button
            key={cover.name}
            type="button"
            aria-pressed={cover.text === text}
            onClick={() => setText(cover.text)}
            className={`min-h-11 rounded-[3px] border px-3 py-1.5 text-sm transition-colors duration-150 ${cover.text === text ? 'border-accent bg-accent-wash text-accent' : 'border-rule bg-surface text-ink-soft hover:border-rule-strong hover:text-ink'}`}
          >
            {cover.name}
          </button>
        ))}
      </div>
      <div className="mt-7">
        <TextLine label="The message to hide in it" value={message} onChange={setMessage} placeholder="Say something" size="text-2xl/[1.4]" />
      </div>
      <div className="mt-7">
        <TextLine label="Passphrase, if you want one" value={secret} onChange={setSecret} placeholder="None" size="text-xl/[1.4]" />
      </div>

      <div className="mt-9 border-t border-rule pt-5" aria-live="polite">
        <p className="text-[11px] font-medium tracking-[0.08em] text-ink-faint uppercase">Send this</p>
        {seal.broken && <p className="mt-2 text-sm text-accent">The words did not arrive. Check the connection and reload.</p>}
        {seal.answer && refused(seal.answer) && <p className="mt-2 text-base text-ink-soft">{why(seal.answer, false)}</p>}
        {!seal.answer && !seal.broken && <p className="mt-2 text-base text-ink-faint">{seal.busy ? 'Numbering every anagram of it…' : 'Type a text and a message.'}</p>}
        {sealed && (
          <div className={`transition-opacity duration-200 ${seal.busy ? 'opacity-40' : ''}`}>
            <Numbered lines={sealed.lines} />
            <div className="mt-6 grid grid-cols-2 gap-2 sm:flex">
              <Press main onClick={() => void copy('lines', same(sealed.lines))}>
                {copied === 'lines' ? 'Copied' : 'Copy the lines'}
              </Press>
              <Press onClick={() => void copy('link', `${location.origin}/sealed#r=${encodeURIComponent(same(sealed.lines).replaceAll('\n', '/'))}`)}>
                {copied === 'link' ? 'Copied' : 'Copy a link'}
              </Press>
            </div>
            <p className="mt-4 text-sm text-ink-soft">
              Letter for letter, this is the text you typed: nothing added, nothing left out. The message takes{' '}
              {Math.max(1, Math.round(sealed.share * 100))}% of the room its anagrams have.
            </p>
          </div>
        )}
      </div>
    </section>
  );

  const read = (
    <section key="read" aria-labelledby="read">
      <Heading id="read">Read</Heading>
      <Area label="The lines you were sent" value={lines} onChange={setGiven} placeholder="Paste them here" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Press disabled={!lines} onClick={mix}>
          Mix up the words
        </Press>
        {given !== null && sealed && (
          <Press onClick={() => setGiven(null)}>Read what I wrote</Press>
        )}
      </div>
      <div className="mt-7">
        <TextLine label="Passphrase, if it has one" value={key} onChange={setKey} placeholder="None" size="text-xl/[1.4]" />
      </div>
      <div className="mt-9 border-t border-rule pt-5" aria-live="polite">
        <p className="text-[11px] font-medium tracking-[0.08em] text-ink-faint uppercase">It says</p>
        {open.broken && <p className="mt-2 text-sm text-accent">The words did not arrive. Check the connection and reload.</p>}
        {open.answer && refused(open.answer) && <p className="mt-2 text-base text-ink-soft">{why(open.answer, true)}</p>}
        {!open.answer && !open.broken && <p className="mt-2 text-base text-ink-faint">{lines ? 'Finding their numbers…' : 'Nothing yet.'}</p>}
        {opened && (
          <p className={`font-display mt-1 text-4xl/[1.25] tracking-tight text-balance break-words text-accent transition-opacity duration-200 sm:text-5xl/[1.2] ${open.busy ? 'opacity-40' : ''}`}>
            {opened.message.join(' ')}
          </p>
        )}
      </div>
    </section>
  );

  return (
    <Room
      wide
      name="Sealed"
      lead="Hide a message in a text without adding, changing, or removing a letter. The message is in which of the text’s anagrams you send."
    >
      <div className="mx-auto mt-10 grid max-w-6xl gap-16 px-6 lg:grid-cols-2 lg:gap-20">{came ? [read, write] : [write, read]}</div>
      <div className="mx-auto mt-16 max-w-6xl px-6">
        <div className="max-w-prose space-y-3 text-sm text-ink-soft">
          <Heading id="how">How it works</Heading>
          <p>
            Every anagram of a line has a number, from the first to the last of them, and Ars Magna can go from either to the
            other without listing the rest. So a message, turned into a number, picks out one anagram, and the anagram gives
            the number back. The lines are all the reader needs, with their words in any order.
          </p>
          <p>
            Several anagrams can say the same thing, so the page sends the one that reads best. A short message in a long text
            leaves it more to choose from.
          </p>
          <p>
            Without a passphrase, anyone with this page can read the message. With one, the numbers are shuffled by it. That
            hides a note from a curious friend. Nobody has reviewed it as cryptography, so don’t trust it with a real secret.
            Everything happens on this page, and nothing you type leaves it.
          </p>
        </div>
      </div>
    </Room>
  );
}

function Heading({ id, children }: { id: string; children: string }) {
  return (
    <h2 id={id} className="font-display mb-4 text-2xl text-ink">
      {children}
    </h2>
  );
}

function Numbered({ lines }: { lines: readonly Line[] }) {
  return (
    <ol className="mt-1 space-y-4">
      {lines.map((line) => (
        <li key={line.words.join(' ')}>
          <p className="font-display text-2xl/snug tracking-tight text-ink sm:text-3xl/snug">{line.words.join(' ')}</p>
          <p className="mt-0.5 text-xs text-ink-faint tabular-nums">
            Anagram {figures(line.place + 1n)} of {figures(line.count)}
          </p>
        </li>
      ))}
    </ol>
  );
}

function Area({ label, value, onChange, placeholder = 'Type a line or a few' }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="block">
      <span className="text-[11px] font-medium tracking-[0.08em] text-ink-faint uppercase">{label}</span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        rows={2}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        className="font-display field-sizing-content block min-h-20 w-full resize-none border-0 border-b border-rule bg-transparent pb-1 text-xl/relaxed tracking-tight text-ink outline-none transition-colors duration-150 placeholder:text-ink-faint focus:border-accent sm:text-2xl/relaxed"
      />
    </label>
  );
}
