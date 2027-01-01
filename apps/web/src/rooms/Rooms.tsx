import type { ReactNode } from 'react';

import { ink, places } from './sonnet/Moving.tsx';
import { Room } from './Room.tsx';

/** One room: its name, what it does, and what it looks like, on a block of one color. */
function Door({ to, name, children, view, color, wide = false }: { to: string; name: string; children: ReactNode; view: ReactNode; color: string; wide?: boolean }) {
  return (
    <li className={wide ? 'sm:col-span-2' : ''}>
      <a href={to} className={`group flex h-full flex-col overflow-hidden rounded-[22px] ${color}`}>
        <div className="p-6 pb-0 sm:p-8 sm:pb-0">
          <h2 className="font-display text-4xl decoration-2 underline-offset-[6px] group-hover:underline sm:text-5xl">{name}</h2>
          <p className="mt-2.5 max-w-[34rem] text-[17px]/snug">{children}</p>
        </div>
        <div className="@container mt-auto [-webkit-text-size-adjust:none] [text-size-adjust:none]">{view}</div>
      </a>
    </li>
  );
}

const Picture = ({ file, alt, size }: { file: string; alt: string; size: readonly [number, number] }) => (
  <img src={`/rooms-pictures/${file}.webp`} alt={alt} width={size[0]} height={size[1]} decoding="async" className="mt-7 h-auto w-full" />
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

const WHITE = 'raised text-ink';

export function Rooms() {
  return (
    <Room wide name="Rooms" lead="The search finds every anagram. Each of these does one other thing with them.">
      <ul className="mx-auto grid max-w-6xl gap-4 px-4 pt-10 sm:grid-cols-2 sm:gap-5 sm:px-6">
        <Door
          wide
          to="/every"
          name="Every One"
          color="bg-blue text-white"
          view={
            <div className="px-6 pt-10 pb-7 sm:px-8 sm:pt-16 sm:pb-8">
              <p className="font-display text-[calc((100cqw-3rem)/10.4)] leading-none tracking-[-0.045em] whitespace-nowrap">21,566,263,775,534,429</p>
              <p className="mt-3 text-[15px]">anagrams of “it was the best of times it was the worst of times”</p>
            </div>
          }
        >
          All the anagrams of a text, printed on one sheet. Zoom from a single slip out to the whole of it, or go to any one.
        </Door>
        <Door
          to="/engine"
          name="The Engine"
          color="bg-yellow text-ink"
          view={
            <div aria-hidden className="font-display px-6 pt-10 pb-7 text-[13.2cqw] leading-[1.06] tracking-[-0.03em] sm:px-8 sm:pb-8">
              <p>dormitory</p>
              <p>dirty room</p>
              <p className="tracking-[0.045em] text-[oklch(0.5_0.2_30)]">dimoorrty</p>
            </div>
          }
        >
          How the search works, step by step, on any text: what it throws out, how it counts without listing, and what it puts first.
        </Door>
        <Door to="/strands" name="Strands" color={WHITE} view={<Picture file="strands" size={[1400, 1000]} alt="“the morse code” over “here come dots,” with each letter running down from one to the other" />}>
          Every letter is a strand that runs down the page, crossing the others to where the next line needs it. You can hear them cross.
        </Door>
        <Door to="/turnabout" name="Turnabout" color={WHITE} view={<Picture file="turnabout" size={[1400, 790]} alt="The same solid letters from the front, ELEVEN PLUS TWO, part of the way round, and from the side, TWELVE PLUS ONE" />}>
          Solid letters that never move. From the front they say one thing, and from the side they say its anagram.
        </Door>
        <Door
          to="/sealed"
          name="Sealed"
          color="bg-green text-white"
          view={
            <div aria-hidden className="font-display flex flex-col gap-[0.9em] px-6 pt-10 pb-8 text-[clamp(1.05rem,5.1cqw,1.7rem)] leading-[1.3] tracking-tight sm:px-8">
              <p className="text-white/70">two roads diverged in a yellow wood and sorry i could not travel both</p>
              <p>do we wade wild gist or any door love nuns cry bad voter tad or hill too</p>
              <p className="text-[1.75em] text-yellow">meet me at noon</p>
            </div>
          }
        >
          A message hidden in a text by which of its anagrams you send. No letter is added, changed, or lost.
        </Door>
        <Door to="/atlas" name="Atlas" color="bg-night text-white" view={<Picture file="atlas" size={[1400, 462]} alt="A dot for every word, farther right for more letters and higher for more two-word anagrams" />}>
          Which words turn into which: 4.7 million two-word anagrams to look up, question, and make lists from.
        </Door>
        <Door
          to="/sonnet"
          name="Sonnet"
          color={WHITE}
          view={
            <div aria-hidden className="font-display px-6 pt-10 pb-8 text-[clamp(1.1rem,6.1cqw,2rem)] leading-[1.42] tracking-tight sm:px-8">
              <p className="mb-2 text-[1.12em]">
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
      </ul>
    </Room>
  );
}
