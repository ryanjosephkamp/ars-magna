import { HAS_SERVER } from '../server.ts';

/**
 * The row above every page: where you are, and where else you can go.
 *
 * Deliberately not sticky. A session here is minutes of scrolling through
 * results, and a bar that follows the reader down ten thousand rows spends the
 * one thing the page is for — vertical space — on chrome they have already
 * read.
 *
 * On a phone the five links share the width there is: each takes what its words
 * need and an even part of the rest, and the type gives a little on the
 * narrowest screens. With text set larger, "How it works" takes two lines.
 *
 * The search page passes `page="/"`, and its wordmark is left out: the h1
 * directly beneath the row already says Ars Magna, and saying it twice in
 * fifty pixels reads as a mistake.
 */

/** The pages the header links to, by the address each is served at. A room is under Rooms. */
export type Page = '/' | '/hits' | '/build' | '/rooms' | '/how';

const LINKS: readonly { href: Page; label: string }[] = [
  { href: '/', label: 'Search' },
  { href: '/hits', label: 'Discover' },
  { href: '/build', label: 'Build' },
  { href: '/rooms', label: 'Rooms' },
  { href: '/how', label: 'How it works' },
];

export function SiteHeader({ page, wide = false }: { page: Page; wide?: boolean }) {
  const wordmark = page !== '/';

  return (
    <header className="print:hidden">
      <div
        className={`mx-auto flex ${wide ? 'max-w-6xl' : 'max-w-3xl'} flex-col gap-3 px-4 pt-4 pb-3 sm:flex-row sm:items-center sm:px-6 sm:pt-5 ${
          wordmark ? 'sm:justify-between' : 'sm:justify-end'
        }`}
      >
        {wordmark && (
          <a
            href="/"
            className="px-2 text-[22px] leading-none font-[760] tracking-[-0.045em] text-ink transition-colors duration-150 hover:text-accent sm:px-0"
          >
            Ars Magna
          </a>
        )}

        <nav aria-label="Pages">
          <ul className="raised flex items-stretch gap-0.5 overflow-x-auto rounded-[14px] p-1 sm:overflow-visible">
            {LINKS.map((link) => {
              const current = link.href === page;
              return (
                <li key={link.href} className="flex-auto sm:flex-none">
                  <a
                    href={link.href}
                    aria-current={current ? 'page' : undefined}
                    className={`flex h-full min-h-10 items-center justify-center rounded-[10px] px-1 text-center text-[clamp(12.5px,3.65vw,14px)] leading-[1.15] font-semibold tracking-[-0.01em] transition-colors duration-150 sm:px-[0.9rem] sm:whitespace-nowrap ${
                      current ? 'bg-ink text-white' : 'text-ink-soft hover:bg-sunken hover:text-ink'
                    }`}
                  >
                    {link.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
      {!HAS_SERVER && (
        <p className={`mx-auto ${wide ? 'max-w-6xl' : 'max-w-3xl'} px-6 pb-1 text-xs text-ink-faint`}>
          Preview: votes and promotions stay in this browser.
        </p>
      )}
    </header>
  );
}
