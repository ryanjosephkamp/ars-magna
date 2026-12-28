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
    <header className="border-b border-rule print:hidden">
      <div
        className={`mx-auto flex ${wide ? 'max-w-6xl' : 'max-w-3xl'} flex-col gap-1.5 px-6 py-4 sm:flex-row sm:items-baseline ${
          wordmark ? 'sm:justify-between' : 'sm:justify-end'
        }`}
      >
        {wordmark && (
          <a
            href="/"
            className="font-display text-lg tracking-tight text-ink transition-colors duration-150
                       hover:text-accent"
          >
            Ars Magna
          </a>
        )}

        <nav aria-label="Pages">
          {/* The negative margin pulls the first link back to the text edge, so
              the row lines up with the page beneath it despite the padding that
              gives each link a tap target. */}
          <ul className="-mx-2 flex flex-wrap items-baseline">
            {LINKS.map((link) => {
              const current = link.href === page;
              return (
                <li key={link.href}>
                  <a
                    href={link.href}
                    aria-current={current ? 'page' : undefined}
                    className={`block px-2 py-1 text-sm transition-colors duration-150 ${
                      current ? 'text-accent' : 'text-ink-soft hover:text-accent'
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
        <p className={`mx-auto ${wide ? 'max-w-6xl' : 'max-w-3xl'} px-6 pb-3 text-xs text-ink-faint`}>
          A preview. Votes and promotions you make here stay in this browser.
        </p>
      )}
    </header>
  );
}
