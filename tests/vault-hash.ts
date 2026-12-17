import { createHash } from 'node:crypto';

// What vault.rs does before replacing the vault: refuse unless the file still has the
// contents the save says it's based on. Throws what the command rejects with.
export function checkExpectedVault(disk: Uint8Array | null, options: unknown): void {
  const expected = (options as { headers?: Record<string, string> } | undefined)?.headers?.['expected-vault'];
  if (!expected) throw { reason: 'other', message: "The save didn't say which version of the vault it's based on" };
  const current = disk?.length ? createHash('sha256').update(disk).digest('hex') : 'none';
  if (current !== expected) throw { reason: 'changed', message: 'The vault was changed on another device since it was opened' };
}
