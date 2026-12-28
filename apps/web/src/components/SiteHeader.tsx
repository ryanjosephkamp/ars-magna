import { HAS_SERVER } from '../server.ts';

/**
 * The row above every page: where you are, and where else you can go.
 *
 * Deliberately not sticky. A session here is minutes of scrolling through
 * results, and a bar that follows the reader down ten thousand rows spends the
 * one thing the page is for — vertical space — on chrome they have already
 * read.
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
          <ul className="raised flex items-center justify-between gap-0.5 rounded-[14px] p-1 sm:justify-start">
            {LINKS.map((link) => {
              const current = link.href === page;
              return (
                <li key={link.href}>
                  <a
                    href={link.href}
                    aria-current={current ? 'page' : undefined}
                    className={`flex min-h-10 items-center rounded-[10px] px-[clamp(0.5rem,2.6vw,0.9rem)] text-[14px] font-semibold tracking-[-0.01em] whitespace-nowrap transition-colors duration-150 ${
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
