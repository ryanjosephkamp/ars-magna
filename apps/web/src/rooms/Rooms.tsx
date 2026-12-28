import type { ReactNode } from 'react';

import { ink, places } from './sonnet/Moving.tsx';
import { Room } from './Room.tsx';

/** One room: what it looks like, its name, and what it does. */
function Door({ to, name, children, view, wide = false }: { to: string; name: string; children: ReactNode; view: ReactNode; wide?: boolean }) {
  return (
    <li className={wide ? 'sm:col-span-2' : ''}>
      <a href={to} className="group block">
        <div className={`overflow-hidden rounded-[3px] border border-rule bg-ground transition-colors duration-150 group-hover:border-rule-strong ${wide ? 'aspect-[37/16.5]' : 'aspect-[8/5]'}`}>{view}</div>
        <h2 className="font-display mt-4 text-2xl tracking-tight text-ink transition-colors duration-150 group-hover:text-accent">{name}</h2>
        <p className="mt-1 max-w-prose text-base text-ink-soft">{children}</p>
      </a>
    </li>
  );
}

const Picture = ({ file, alt, size }: { file: string; alt: string; size: readonly [number, number] }) => (
  <img src={`/rooms-pictures/${file}.webp`} alt={alt} width={size[0]} height={size[1]} decoding="async" className="size-full object-cover" />
);

const TITLE = 'Life is what happens to you';
const VERSE = ['Unhappy titles shoo a wife', 'Too happy fuel has its wine', 'Potatoes push a whiny life', 'We pay that opus of his line'];

/** A line in the colors its letters have in the title. */
function Colored({ line, title }: { line: string; title: string }) {
  const letters = title.replace(/[^a-z]/gi, '');
  const home = places(letters, line.replace(/[^a-z]/gi, ''));
  let k = 0;
  return <>{[...line].map((c, i) => (/[a-z]/i.test(c) ? <span key={i} style={{ color: ink(home[k++]!, letters.length) }}>{c}</span> : c))}</>;
}

export function Rooms() {
  return (
    <Room wide name="Rooms" lead="The search finds every anagram. Each of these does one other thing with them.">
      <ul className="mx-auto grid max-w-6xl gap-x-8 gap-y-14 px-6 pt-10 sm:grid-cols-2">
        <Door wide to="/strands" name="Strands" view={<Picture file="strands" size={[1850, 825]} alt="“the morse code” over “here come dots,” with each letter running down from one to the other" />}>
          Every letter is a strand that runs down the page, crossing the others to where the next line needs it. You can hear them cross.
        </Door>
        <Door to="/turnabout" name="Turnabout" view={<Picture file="turnabout" size={[1400, 874]} alt="The solid letters of ELEVEN PLUS TWO, seen from between its two sides" />}>
          Solid letters that never move. From the front they say one thing, and from the side they say its anagram.
        </Door>
        <Door
          to="/sonnet"
          name="Sonnet"
          view={
            <div aria-hidden className="font-display @container flex size-full flex-col justify-center px-[7%] text-[clamp(1rem,2.1vw,1.5rem)] leading-[1.55] tracking-tight">
              <p className="mb-2 text-[1.15em]">
                <Colored line={TITLE} title={TITLE} />
              </p>
              {VERSE.map((line) => (
                <p key={line}>
                  <Colored line={line} title={TITLE} />
                </p>
              ))}
            </div>
          }
        >
          Fourteen lines that rhyme and keep the beat, written out of any title. Every one is an anagram of it.
        </Door>
        <Door
          to="/sealed"
          name="Sealed"
          view={
            <div aria-hidden className="font-display flex size-full flex-col justify-center gap-[1.1em] px-[7%] text-[clamp(1rem,2.1vw,1.5rem)] leading-[1.45] tracking-tight">
              <p className="text-ink-faint">two roads diverged in a yellow wood and sorry i could not travel both</p>
              <p className="text-ink">do we wade wild gist or any door love nuns cry bad voter tad or hill too</p>
              <p className="text-[1.3em] text-accent">meet me at noon</p>
            </div>
          }
        >
          A message hidden in a text by which of its anagrams you send. No letter is added, changed, or lost.
        </Door>
        <Door to="/atlas" name="Atlas" view={<Picture file="atlas" size={[1400, 875]} alt="A map of every word by its length and its number of anagrams, with “retain” joined to the words one letter away" />}>
          Which words turn into which: 4.7 million two-word anagrams to look up, question, and make lists from.
        </Door>
      </ul>
    </Room>
  );
}
