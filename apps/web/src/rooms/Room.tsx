import type { ReactNode } from 'react';

import { SiteFooter } from '../components/SiteFooter.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';

/** A room's page: the site's header, the room's name and what it does, the room, and the footer. */
export function Room({
  name,
  children,
  lead,
  wide = false,
  foot = true,
}: {
  name: string;
  lead: ReactNode;
  children: ReactNode;
  wide?: boolean;
  foot?: boolean;
}) {
  const measure = wide ? 'max-w-6xl' : 'max-w-3xl';
  return (
    <div className="min-h-dvh">
      <SiteHeader page="/rooms" wide={wide} />
      <main>
        <header className={`mx-auto ${measure} px-6 pt-10 sm:pt-16`}>
          <h1 className="font-display text-4xl tracking-[-0.02em] text-ink sm:text-5xl">{name}</h1>
          <p className="mt-3 max-w-prose text-base text-ink-soft">{lead}</p>
        </header>
        {children}
      </main>
      {foot && (
        <div className={`mx-auto ${measure} px-6 pt-20 pb-16`}>
          <SiteFooter />
        </div>
      )}
    </div>
  );
}

/** The one-line text field the rooms share, in the search page's own style. */
export function TextLine({
  label,
  value,
  onChange,
  placeholder = 'Type anything',
  size = 'text-3xl/[1.4] sm:text-4xl/[1.4]',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  size?: string;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-medium tracking-[0.08em] text-ink-faint uppercase">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="done"
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        className={`font-display w-full border-0 border-b border-rule bg-transparent pb-1 tracking-tight text-ink outline-none transition-colors duration-150 placeholder:text-ink-faint focus:border-accent ${size}`}
      />
    </label>
  );
}

const BUTTON =
  'inline-flex min-h-11 items-center justify-center rounded-[3px] border px-4 py-2 text-sm whitespace-nowrap transition-colors duration-150 disabled:opacity-50';

/** A room's button: the one that does the main thing is filled. */
export function Press({
  children,
  onClick,
  main = false,
  pressed,
  disabled = false,
  className = '',
}: {
  children: ReactNode;
  onClick: () => void;
  main?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const look = main
    ? 'border-accent bg-accent text-white hover:bg-accent-hover'
    : pressed
      ? 'border-accent bg-accent-wash text-accent'
      : 'border-rule bg-surface text-ink-soft hover:border-rule-strong hover:text-ink';
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={pressed} className={`${BUTTON} ${look} ${className}`}>
      {children}
    </button>
  );
}
