import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { invoke } from '@tauri-apps/api/core';
import {
  decryptPlanRaw,
  encryptPlanRaw,
  PBKDF2_ITERATIONS_CURRENT,
  PBKDF2_ITERATIONS_LEGACY,
} from '~/lib/crypto';
import {
  loadEncryptedPlan,
  packEncrypted,
  unpackEncrypted,
  UnsupportedVaultFormatError,
} from '~/lib/vault-storage';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

// Made by 1.2.1's code (format 1, PBKDF2 at 100,000) before 1.3.0 changed anything.
const FORMAT_1_VAULT = new Uint8Array(readFileSync('tests/fixtures/vault-format-1.enc'));
const FIXTURE_PLAN = JSON.parse(readFileSync('tests/fixtures/format-1-plan.json', 'utf8'));
const FIXTURE_PASSPHRASE = 'fixture passphrase 1.2.1';

describe('vault.enc format', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it('opens a vault written by 1.2.1 at 100,000 rounds', async () => {
    const data = unpackEncrypted(FORMAT_1_VAULT);
    expect(data.iterations).toBe(PBKDF2_ITERATIONS_LEGACY);
    expect(await decryptPlanRaw(data, FIXTURE_PASSPHRASE)).toEqual(FIXTURE_PLAN);
  });

  it('writes a vault at 100,000 rounds in exactly the 1.2.1 layout, so 1.2.1 can still open it', () => {
    expect(packEncrypted(unpackEncrypted(FORMAT_1_VAULT))).toEqual(FORMAT_1_VAULT);
  });

  it('records the round count in format 2 and reads it back', async () => {
    const encrypted = await encryptPlanRaw(FIXTURE_PLAN, FIXTURE_PASSPHRASE, PBKDF2_ITERATIONS_CURRENT);
    const bytes = packEncrypted(encrypted);

    expect(bytes[0]).toBe(2);
    expect(new DataView(bytes.buffer).getUint32(2, false)).toBe(600_000);
    const unpacked = unpackEncrypted(bytes);
    expect(unpacked.iterations).toBe(PBKDF2_ITERATIONS_CURRENT);
    expect(await decryptPlanRaw(unpacked, FIXTURE_PASSPHRASE)).toEqual(FIXTURE_PLAN);
  });

  it('treats a round count outside the allowed range as damage', async () => {
    const bytes = packEncrypted(await encryptPlanRaw(FIXTURE_PLAN, FIXTURE_PASSPHRASE, PBKDF2_ITERATIONS_CURRENT));
    for (const tampered of [1_000, 50_000_000]) {
      new DataView(bytes.buffer).setUint32(2, tampered, false);
      await expect(decryptPlanRaw(unpackEncrypted(bytes), FIXTURE_PASSPHRASE)).rejects.toThrow(
        'Incorrect passphrase or corrupted data'
      );
    }
  });

  it('says a vault from a newer version needs a newer version, instead of blaming the passphrase', async () => {
    const future = FORMAT_1_VAULT.slice();
    future[0] = 3;
    expect(() => unpackEncrypted(future)).toThrow(UnsupportedVaultFormatError);

    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === 'read_vault' ? future.buffer : null));
    await expect(loadEncryptedPlan()).rejects.toThrow('saved by a newer version of ForwardScribe');
  });
});
