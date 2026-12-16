import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { SessionProvider, useSession } from '~/lib/session-context';
import { decryptPlanRaw, encryptPlanRaw, PBKDF2_ITERATIONS_CURRENT } from '~/lib/crypto';
import { flushPendingVaultWrite, packEncrypted, unpackEncrypted } from '~/lib/vault-storage';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

// A vault written by 1.2.1 (format 1, PBKDF2 at 100,000), on a fake disk.
const FORMAT_1_VAULT = new Uint8Array(readFileSync('tests/fixtures/vault-format-1.enc'));
const PASSPHRASE = 'fixture passphrase 1.2.1';

let disk: Uint8Array;
let archived: Uint8Array[];
let writes: Uint8Array[];
let mtime: number;

function Harness() {
  const { plan, isEncrypted, unlock, savePlan, vaultIterations, upgradeVaultSecurity, reloadVaultAfterStaleWrite } = useSession();
  return (
    <div>
      <div data-testid="encrypted">{isEncrypted ? 'yes' : 'no'}</div>
      <div data-testid="iterations">{vaultIterations ?? 'none'}</div>
      <div data-testid="title">{plan?.title ?? ''}</div>
      <button onClick={() => unlock(PASSPHRASE)}>unlock</button>
      <button onClick={() => plan && savePlan({ ...plan, title: 'Edited' })}>edit</button>
      <button onClick={() => upgradeVaultSecurity().catch(() => {})}>upgrade</button>
      <button onClick={() => reloadVaultAfterStaleWrite()}>reload</button>
    </div>
  );
}

const iterations = () => screen.getByTestId('iterations').textContent;

async function unlocked() {
  render(
    <SessionProvider>
      <Harness />
    </SessionProvider>
  );
  await waitFor(() => expect(screen.getByTestId('encrypted').textContent).toBe('yes'));
  fireEvent.click(screen.getByText('unlock'));
  await waitFor(() => expect(screen.getByTestId('title').textContent).toBe('Format 1 fixture'));
}

async function edit() {
  fireEvent.click(screen.getByText('edit'));
  await waitFor(() => expect(screen.getByTestId('title').textContent).toBe('Edited'));
  expect(await flushPendingVaultWrite()).toBe(true);
}

describe('opt-in vault security upgrade', () => {
  beforeEach(() => {
    disk = FORMAT_1_VAULT.slice();
    archived = [];
    writes = [];
    mtime = 1;
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      switch (cmd) {
        case 'get_vault_dir':
          return '/fake/vault';
        case 'read_vault':
          return disk.slice().buffer;
        case 'write_vault':
          disk = new Uint8Array(args as Uint8Array);
          writes.push(disk);
          mtime += 1;
          return null;
        case 'archive_vault':
          archived.push(disk.slice());
          return null;
        case 'vault_mtime':
          return mtime;
        default:
          return null;
      }
    });
  });

  it('keeps saving a 1.2.1 vault in the 1.2.1 format until the user upgrades it', async () => {
    await unlocked();
    expect(iterations()).toBe('100000');

    await edit();

    expect(disk[0]).toBe(1);
    const saved = await decryptPlanRaw(unpackEncrypted(disk), PASSPHRASE);
    expect(saved.title).toBe('Edited');
  });

  it('reuses the derived key for saves, with a fresh IV every time', async () => {
    await unlocked();
    await edit();
    const first = unpackEncrypted(disk);
    fireEvent.click(screen.getByText('edit'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await flushPendingVaultWrite()).toBe(true);
    const second = unpackEncrypted(disk);

    expect(writes.length).toBeGreaterThanOrEqual(2);
    expect(second.salt).toEqual(unpackEncrypted(FORMAT_1_VAULT).salt);
    expect(second.salt).toEqual(first.salt);
    expect(second.iv).not.toEqual(first.iv);
    expect((await decryptPlanRaw(second, PASSPHRASE)).title).toBe('Edited');
  });

  it('keeps a copy of the vault, then rewrites it at 600,000 rounds', async () => {
    await unlocked();
    fireEvent.click(screen.getByText('upgrade'));
    await waitFor(() => expect(iterations()).toBe('600000'));

    expect(archived).toHaveLength(1);
    expect(archived[0][0]).toBe(1);
    expect(disk[0]).toBe(2);
    const upgraded = unpackEncrypted(disk);
    expect(upgraded.iterations).toBe(PBKDF2_ITERATIONS_CURRENT);
    const plan = await decryptPlanRaw(upgraded, PASSPHRASE);
    expect(plan.title).toBe('Format 1 fixture');
    expect(plan.auditLogs.at(-1)?.details).toBe('Vault security upgraded to 600,000 key-derivation rounds');

    await edit();
    expect(unpackEncrypted(disk).iterations).toBe(PBKDF2_ITERATIONS_CURRENT);
  });

  it('writes nothing upgraded when the copy of the vault cannot be made', async () => {
    await unlocked();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const base = vi.mocked(invoke).getMockImplementation()!;
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === 'archive_vault') throw 'disk full';
      return base(cmd, args);
    });

    fireEvent.click(screen.getByText('upgrade'));
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(await flushPendingVaultWrite()).toBe(true);

    expect(iterations()).toBe('100000');
    expect(writes.every((bytes) => bytes[0] === 1)).toBe(true);
    expect(disk[0]).toBe(1);
  });

  it('keeps 600,000 rounds when another device upgraded the vault, instead of saving it back down', async () => {
    await unlocked();
    expect(await flushPendingVaultWrite()).toBe(true);

    // The other Mac upgrades, and the sync provider delivers its file.
    const theirs = await decryptPlanRaw(unpackEncrypted(disk), PASSPHRASE);
    disk = packEncrypted(await encryptPlanRaw(theirs, PASSPHRASE, PBKDF2_ITERATIONS_CURRENT));
    mtime += 1;
    fireEvent.click(screen.getByText('reload'));
    await waitFor(() => expect(iterations()).toBe('600000'));

    await edit();
    expect(unpackEncrypted(disk).iterations).toBe(PBKDF2_ITERATIONS_CURRENT);
  });
});
