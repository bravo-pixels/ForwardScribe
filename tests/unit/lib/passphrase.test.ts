import { describe, it, expect } from 'vitest';
import { calculatePassphraseStrength, findPassphraseProblem } from '~/lib/passphrase';

describe('13: rules for a new passphrase', () => {
  it('needs 12 characters, counted as the user sees them', () => {
    expect(findPassphraseProblem('kestrel-fig')).toBe('tooShort');
    expect(findPassphraseProblem('kestrel-figs')).toBeNull();
    expect(findPassphraseProblem('🦊🐢kestrel')).toBe('tooShort');
  });

  it.each([
    'Password1234!', 'P@ssw0rd1234', 'passwordpassword', 'Password1Password1', 'password password', 'MyPassword2026',
    'welcome-admin-1', 'qwertyuiop123', 'ForwardScribe1!', '1qaz2wsx3edc', 'Correct Horse Battery Staple',
    '123456789012', 'abcdefghijklm', '987654321098', 'aaaaaaaaaaaa', '121212121212',
  ])('refuses the common passphrase %s', (passphrase) => {
    expect(findPassphraseProblem(passphrase)).toBe('tooCommon');
    expect(calculatePassphraseStrength(passphrase).label).toBe('weak');
  });

  it.each([
    'maple harbor lantern river', 'my dragon eats purple soap', 'vK9#tq2!LmZx', 'пять рыжих лисиц бегут', 'VeryStrongP@ssw0rd!',
  ])('accepts %s', (passphrase) => {
    expect(findPassphraseProblem(passphrase)).toBeNull();
  });

  it('rewards length over a mix of symbols', () => {
    expect(calculatePassphraseStrength('elizabethann').label).toBe('weak');
    expect(calculatePassphraseStrength('Elizabeth1985!').label).toBe('fair');
    expect(calculatePassphraseStrength('maple harbor lantern').label).toBe('good');
    expect(calculatePassphraseStrength('maple harbor lantern river copper tide').label).toBe('strong');
  });

  it('does not take repetition for length', () => {
    expect(calculatePassphraseStrength('abababababababababababababababx').label).toBe('weak');
  });
});
