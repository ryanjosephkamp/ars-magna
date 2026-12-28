/** One of the dictionary files the site serves, as bytes. */
export function artifact(kind: 'full' | 'tiers' | 'classes' | 'reading'): Uint8Array;
/** The engine the current one replaced, loaded with the same dictionary. */
export function old(): Promise<unknown>;
