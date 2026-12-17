import { describe, it, expect } from 'vitest';
import { localDateStamp } from '~/lib/local-date';

describe('localDateStamp', () => {
  // Both ends of the day, so the UTC date is wrong for one of them in any other time zone.
  it.each([[0, 5], [23, 55]])('is the local calendar date at %i:%i', (hour, minute) => {
    expect(localDateStamp(new Date(2026, 0, 9, hour, minute))).toBe('2026-01-09');
  });
});
