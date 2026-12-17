// The rules for new passphrases, in one place. They apply only when a passphrase is being
// chosen. Unlocking and restoring never check them, so older, shorter ones keep working.
export const MIN_PASSPHRASE_LENGTH = 12;

export type PassphraseProblem = 'tooShort' | 'tooCommon';

// Words that common passwords are built from. One or two of these, with only digits and
// symbols around them ("Password1234!"), is among the first things anyone would try.
const COMMON_WORDS = [
  'password', 'passwort', 'passphrase', 'passcode', 'qwerty', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'zxcvbnm',
  'letmein', 'iloveyou', 'welcome', 'admin', 'administrator', 'login', 'secret', 'changeme', 'default', 'master',
  'monkey', 'dragon', 'sunshine', 'princess', 'football', 'baseball', 'basketball', 'superman', 'batman', 'starwars',
  'whatever', 'trustno', 'shadow', 'computer', 'internet', 'forwardscribe', 'lifebinder', 'binder', 'vault', 'my',
];
const COMMON_PATTERN = new RegExp(`^(?:${COMMON_WORDS.join('|')}){1,2}$`);

// Common ones that the word pattern doesn't cover, in lowercase letters and digits only.
const COMMON_PASSPHRASES = new Set([
  '1qaz2wsx3edc', '1qaz2wsx3edc4rfv', '1q2w3e4r5t6y', '1q2w3e4r5t6y7u8i', 'qazwsxedcrfv', 'qweasdzxc123', '123qweasdzxc',
  'qwertyuiopasdfghjkl', 'qwertyuiopasdfghjklzxcvbnm', 'abc123abc123', 'correcthorsebatterystaple', 'thequickbrownfox',
]);

const LOOKALIKES: Record<string, string> = { '@': 'a', '4': 'a', '3': 'e', '1': 'i', '!': 'i', '0': 'o', '$': 's', '5': 's', '7': 't' };

// "abcabcabc" becomes "abc".
const withoutRepeats = (text: string) => text.replace(/^(.+?)\1+$/su, '$1');

// "123456789012" or "abcdefghijkl", up or down.
function isSequence(text: string): boolean {
  const steps = Array.from(text).slice(1).map((char, i) => {
    const previous = Array.from(text)[i];
    if (previous === '9' && char === '0') return 1;
    if (previous === '0' && char === '9') return -1;
    return char.codePointAt(0)! - previous.codePointAt(0)!;
  });
  return steps.length > 0 && Math.abs(steps[0]) === 1 && steps.every((step) => step === steps[0]);
}

function isCommon(passphrase: string): boolean {
  const text = passphrase.normalize('NFKC').toLowerCase();
  const unit = withoutRepeats(text);
  if (Array.from(unit).length <= 4 || isSequence(unit)) return true;

  if (COMMON_PASSPHRASES.has(text.replace(/[^a-z0-9]/g, ''))) return true;

  // Outer digits and symbols go first, so the "1234!" in "P@ssw0rd1234!" isn't read as letters.
  const word = unit
    .replace(/^[^a-z]+|[^a-z]+$/g, '')
    .replace(/[@431!0$57]/g, (char) => LOOKALIKES[char])
    .replace(/[^a-z]/g, '');
  return COMMON_PATTERN.test(withoutRepeats(word));
}

// An accented letter can be one character or a letter plus an accent, depending on the keyboard
// and system. They look the same but give different keys. New passphrases always use the
// composed form, which is what a Mac keyboard types.
export function composePassphrase(passphrase: string): string {
  return passphrase.normalize('NFC');
}

export function isSamePassphrase(a: string, b: string): boolean {
  return composePassphrase(a) === composePassphrase(b);
}

// Opens something with a passphrase as typed, then in its other forms, because a vault or backup
// made before 1.3.1 may use any of them. One without accents has a single form, so it's tried
// once. Fails with the first error.
export async function tryPassphraseForms<T>(passphrase: string, open: (form: string) => Promise<T>): Promise<T> {
  const [typed, ...others] = new Set([passphrase, composePassphrase(passphrase), passphrase.normalize('NFD')]);
  try {
    return await open(typed);
  } catch (error) {
    for (const form of others) {
      try {
        return await open(form);
      } catch {
        // Not this form either.
      }
    }
    throw error;
  }
}

// Why a passphrase can't be used as a new one, or null if it can.
export function findPassphraseProblem(passphrase: string): PassphraseProblem | null {
  if (Array.from(composePassphrase(passphrase)).length < MIN_PASSPHRASE_LENGTH) return 'tooShort';
  return isCommon(passphrase) ? 'tooCommon' : null;
}

export type PassphraseStrength = 'weak' | 'fair' | 'good' | 'strong';

// A rough guide, not a rule. Length counts most, because a few unrelated words are both
// stronger and easier to remember than a short mix of symbols.
export function calculatePassphraseStrength(passphrase: string): {
  score: 1 | 2 | 3 | 4;
  label: PassphraseStrength;
  problem: PassphraseProblem | null;
} {
  const problem = findPassphraseProblem(passphrase);
  const characters = Array.from(composePassphrase(passphrase));
  let score = 1;

  if (!problem && new Set(characters).size >= 6) {
    const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{N}]/u].filter((kind) => kind.test(passphrase)).length;
    score = [16, 20, 28].filter((length) => characters.length >= length).length + (kinds >= 3 ? 2 : 1);
  }

  const capped = Math.min(score, 4) as 1 | 2 | 3 | 4;
  return { score: capped, label: (['weak', 'fair', 'good', 'strong'] as const)[capped - 1], problem };
}
