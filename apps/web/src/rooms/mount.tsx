import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { startOffline } from '../offline.ts';
import '../styles.css';

/** Puts a page on the screen and makes it work offline after one visit. */
export function mount(page: ReactNode): void {
  const root = document.getElementById('root');
  if (!root) throw new Error('#root not found');
  createRoot(root).render(<StrictMode>{page}</StrictMode>);
  startOffline();
}
