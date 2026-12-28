import type { Opened, Refusal, Sealed } from './seal.ts';

export type Job =
  | { readonly k: 'seal'; readonly id: number; readonly text: string; readonly message: string; readonly passphrase: string }
  | { readonly k: 'open'; readonly id: number; readonly text: string; readonly passphrase: string };

export type Reply = { readonly id: number; readonly answer: Sealed | Opened | Refusal | null };
