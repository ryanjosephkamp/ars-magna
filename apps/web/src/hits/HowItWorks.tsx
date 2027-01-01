import { SECTIONS, type Shelf } from './build.ts';
import { LIMITS } from '../votes/core.ts';
import { ATLAS_DATASET } from '../dataset.ts';
import { SiteFooter } from '../components/SiteFooter.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';

/** What each section's meaning adds to on this page. */
const SECTION_MORE: Record<Shelf, string> = {
  greatest: 'I choose every one by name. Votes never put an anagram here.',
  interesting: 'A model judged how closely each anagram relates to its original and how it reads. These have the clearest links, and I kept each one by hand.',
  stretch: 'Judged the same way, with a link that holds only loosely.',
};

/** The rules of Discover, written for readers: the sections, what a vote does, and what is stored. */
export function HowItWorks() {
  return (
    <div className="min-h-dvh">
      <SiteHeader page="/how" />
      <main className="mx-auto max-w-3xl px-6 pt-16 pb-24 sm:pt-24">
        <header className="mb-12">
          <h1 className="headline text-ink">How it works</h1>
          <p className="mt-2 max-w-prose text-sm text-ink-soft">
            Discover lists anagrams that say something about the name, company, product, title, place or phrase their letters came from.
          </p>
        </header>

        <a href="/engine" className="group mb-14 block rounded-[22px] bg-yellow p-6 text-ink sm:p-8">
          <h2 className="font-display text-3xl group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">How the search works</h2>
          <p className="mt-2 max-w-prose text-base">
            Give it a text and watch each step: how 378,881 words are cut to the ones that fit, how the anagrams are counted without being listed, and how the best come first.
          </p>
        </a>

        <section aria-labelledby="sections-title" className="border-t border-rule-strong pt-8">
          <h2 id="sections-title" className="font-display text-3xl text-ink">
            Three sections
          </h2>
          <dl className="mt-4 divide-y divide-rule border-y border-rule">
            {SECTIONS.map((s) => (
              <div key={s.shelf} className="grid gap-1 py-4 sm:grid-cols-[10rem_1fr] sm:gap-6">
                <dt className="font-display text-xl text-ink">{s.label}</dt>
                <dd className="max-w-prose text-sm text-ink-soft">
                  {s.note} {SECTION_MORE[s.shelf]}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="votes-title" className="mt-14">
          <h2 id="votes-title" className="font-display text-3xl text-ink">
            Votes
          </h2>
          <div className="mt-4 flex max-w-prose flex-col gap-3 text-sm text-ink-soft">
            <p>
              Press Vote on an anagram you like. A browser has one vote for each anagram, and pressing Vote again takes it back. There are no
              votes against.
            </p>
            <p>
              A search lists the anagrams of its letters that are on Discover above the complete list. In the list, a row with the same
              words, or other spellings of them, carries Vote instead of Promote.
            </p>
            <p>
              Most votes, the usual order, lists the most voted first in each section, and a tie goes A to Z. Newest and A to Z are there too.
            </p>
            <p>Votes put anagrams forward for a second look. They never move an anagram from one section to another by themselves.</p>
          </div>
        </section>

        <section aria-labelledby="promote-title" className="mt-14">
          <h2 id="promote-title" className="font-display text-3xl text-ink">
            Promote
          </h2>
          <div className="mt-4 flex max-w-prose flex-col gap-3 text-sm text-ink-soft">
            <p>
              Every other anagram in a search has a Promote button. Press it to put that anagram forward for Discover. A browser has one
              promotion for each anagram, and pressing Promote again takes it back. There are no promotions against.
            </p>
            <p>
              A routine that uses a language model reads promoted anagrams, the most promoted first. It places each one in Interesting or
              A stretch, or leaves it out when the link does not hold, and an anagram it leaves out is read again once its promotions have
              doubled. That routine is switched off for now, so I read them myself. I approve every placement before it appears. Once an
              anagram is on Discover, each promotion of it counts as a vote. Promotions never put an anagram in Greatest Hits: I pick those
              by hand.
            </p>
          </div>
        </section>

        <section aria-labelledby="build-title" className="mt-14">
          <h2 id="build-title" className="font-display text-3xl text-ink">
            Build
          </h2>
          <div className="mt-4 flex max-w-prose flex-col gap-3 text-sm text-ink-soft">
            <p>
              <a href="/build" className="underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent">
                Build
              </a>{' '}
              is where you make an anagram by hand. Type a text and an anagram of it. The page shows which letters are left, checks that the
              letters match and that every word is in the dictionary you choose, and lets you send the anagram to Discover.
            </p>
            <p>
              A submission counts as your promotion of that anagram and goes to the same review. It keeps the text, the words, the dictionary,
              the category you chose, and, when you give them, what the input is, why it is good, and how to credit you.
            </p>
            <p>
              The address carries both boxes, so a check can be shared as a link, and the page can be printed or its figures exported. Every
              search result and every anagram here opens in Build with its own words in place.
            </p>
          </div>
        </section>

        <section aria-labelledby="check-title" className="mt-14">
          <h2 id="check-title" className="font-display text-3xl text-ink">
            The check before voting
          </h2>
          <p className="mt-4 max-w-prose text-sm text-ink-soft">
            Before the first vote, promotion or submission of a visit, Cloudflare Turnstile checks that the browser is not an automated one.
            Most of the time it asks nothing, and now and then it asks for a click. A connection can vote {LIMITS.vote} times an hour and promote{' '}
            {LIMITS.promote} times an hour. A submission counts as a promotion.
          </p>
        </section>

        <section aria-labelledby="stored-title" className="mt-14">
          <h2 id="stored-title" className="font-display text-3xl text-ink">
            What is stored
          </h2>
          <ul className="mt-4 flex max-w-prose list-disc flex-col gap-2 pl-5 text-sm text-ink-soft marker:text-rule-strong">
            <li>A random id your browser makes and keeps, sent with each vote and promotion.</li>
            <li>Which anagrams that id voted for or promoted, and when.</li>
            <li>With a promotion: the text searched, the words in the order shown, and the dictionary used.</li>
            <li>
              With a submission: also its category and, when you give them, what the input is, why it’s good, and a credit.
            </li>
            <li>
              Each day, the site publishes how many votes and promotions every anagram has. A promoted anagram that isn’t on Discover yet
              appears only under a code, not its words.
            </li>
            <li>
              To stop floods of votes, a code made from your connection’s address, a secret, and the day. It changes every day and can’t be
              turned back into the address, which is never stored.
            </li>
            <li>
              No cookies and no accounts. Clearing this site’s data gives your browser a new id, and the votes and promotions it made stay counted.
            </li>
          </ul>
          <p className="mt-4 max-w-prose text-sm text-ink-soft">
            What you submit is read by the review and will be published as an anagram for Discover upon my approval. (Don’t worry, I’m not
            picky 😂). If approved, the site will post your text, the submission’s credit (however you want to be credited, if you do), and
            what the input was at the time of the review. Your id is never published, and neither is what you write under “Why it is good.”
          </p>
        </section>

        <section aria-labelledby="words-title" className="mt-14">
          <h2 id="words-title" className="font-display text-3xl text-ink">
            The words
          </h2>
          <p className="mt-4 max-w-prose text-sm text-ink-soft">
            Every anagram here is built from the{' '}
            <a
              href="https://huggingface.co/datasets/ryanjosephkamp/english-openlist"
              className="underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent"
            >
              English OpenList
            </a>{' '}
            at a pinned revision, plus a short, public list of words this site has
            added, each with its meaning and where it came from. The vocabulary is always something you can look up rather than guess at.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            The{' '}
            <a href="/atlas" className="underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent">
              Atlas
            </a>{' '}
            has every one-word and two-word anagram between 116,074 of them{ATLAS_DATASET.published ? ', and it is ' : '.'}
            {ATLAS_DATASET.published && (
              <>
                <a href={ATLAS_DATASET.href} className="underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-accent hover:decoration-accent">
                  a dataset on Hugging Face
                </a>
                {' too.'}
              </>
            )}
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            Apostrophes, hyphens, and other punctuation carry no letters: they are dropped from the text, never required in an anagram, and
            appear only inside a listed form.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            A <b className="font-medium text-ink">form</b> is a spelling with an apostrophe or hyphen whose letters are one word:{' '}
            <i>it’s</i> is the letters <i>its</i>, and <i>don’t</i> is the letters <i>dont</i>.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            The site lists its forms with a meaning and a source, and they are searchable in every dictionary. A row shows <i>don’t</i> with
            its apostrophe, since nothing else spells those letters. A row spells <i>its</i> as the word, and the word panel lists{' '}
            <i>it’s</i> beside it.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            Possessives are never listed: <i>dog’s</i> is the letters of <i>dogs</i>, which the search already finds.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            An anagram rearranges what was typed. Ars Magna will never <i>replace</i> your input characters or words with something else: a
            number is never read as its name, and a symbol is never read as a letter or a word.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            If you enter the number <i>4</i>, it won’t be replaced by the letters in <i>four</i> before being rearranged, and vice versa.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            Only spaces, punctuation, apostrophes, hyphens, and capitals may be added or taken away.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            However, in the real world, some characters or non-word combinations (like <i>4ever</i>) are commonly used in place of valid
            letters, words, expressions, and the like.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            Plenty of websites can rearrange text input into valid English anagram outputs. There are better algorithms than others, but the
            idea is simple. What isn’t so simple is something Ars Magna does well: finding creative results that actually make sense, even
            if it requires “thinking outside the box” and adopting non-standard word forms.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            To cover the widest range of anagrams, Ars Magna will additionally check whether an input with digits or symbols can produce a
            meaningful output when those characters are used in relatively common informal ways.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            A digit, or one of the symbols <i>@ $ &amp; % + #</i> (and <i>!</i> or <i>?</i> inside a word), is a character of the text like
            a letter, and an anagram has to use it as itself.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            <i>Blink-182</i> is eight characters (since the hyphen is omitted), and the line under the field gives each digit one of its
            own, <i>1 as itself</i>.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            No word has a digit, so a text with one has no anagram of words alone.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            What can use the digits are the <b className="font-medium text-ink">term classes</b>, and each is one tick of Terms, beside the
            dictionary:
          </p>
          <ul className="mt-3 flex max-w-prose list-disc flex-col gap-1 pl-5 text-sm text-ink-soft marker:text-rule-strong">
            <li>A numeral of the text’s own digits (<i>182</i>);</li>
            <li>a symbol read as its word (<i>&amp;</i> as <i>and</i>);</li>
            <li>a character read as a word (<i>2</i> as <i>to</i>);</li>
            <li>a blend that sounds like one (<i>b8</i> as <i>bait</i>);</li>
            <li>an initialism (<i>WTF</i>); or</li>
            <li>a name (<i>eiffel</i>).</li>
          </ul>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            The site uses words alone by default, but you can turn on term classes if you want. A term that is not a word is underlined on
            its row, and opening the row says what it is, what it stands for, and where it comes from.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            A digit or a symbol may also stand for one letter, such as <i>$</i> as <i>s</i> or <i>7</i> as <i>t</i> or <i>v</i>. That is the
            line’s own choice under the field. The search then tries the character both ways and writes it where the letter went, so{' '}
            <i>Ke$ha</i> gives <i>$hake</i>. It is on for <i>$</i>, <i>!</i>, and <i>@</i>, and off for digits, since a digit in a text is
            usually a number.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            On the search page, Must exclude takes a word out of the dictionary for that search alone and leaves its other spellings, so
            every count is still exact.
          </p>
          <p className="mt-3 max-w-prose text-sm text-ink-soft">
            The text itself, its words in any order, is never listed as its own anagram. Where another word shares a word’s letters, the row
            is shown with that word instead, so <i>below</i> appears as <i>elbow</i>. Where none does, the row is left out, the count is one
            fewer, and the page says so. The same letters spaced differently are an anagram: <i>applesauce</i> for <i>apple sauce</i>.
          </p>
        </section>

        <SiteFooter />
      </main>
    </div>
  );
}
