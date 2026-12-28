import { describe, expect, it } from 'vitest';

import { goOn } from './goOn.ts';

describe('where a half-built anagram stands', () => {
  it('has everything left before anything is typed', () => {
    expect(goOn('dormitory', '')).toEqual({ said: [], begun: '', left: 'dormitory' });
  });
  it('takes a finished word out and keeps the one being typed apart', () => {
    expect(goOn('dormitory', 'dirty ')).toEqual({ said: ['dirty'], begun: '', left: 'omor' });
    expect(goOn('dormitory', 'dirty ro')).toEqual({ said: ['dirty'], begun: 'ro', left: 'omor' });
    expect(goOn('dormitory', 'Dirt')).toEqual({ said: [], begun: 'dirt', left: 'dormitory' });
  });
  it('says nothing once a word uses a letter the text has not got', () => {
    expect(goOn('dormitory', 'zebra ')).toBeNull();
  });
  it('leaves nothing when every letter is used', () => {
    expect(goOn('dormitory', 'dirty room ')?.left).toBe('');
  });
});
