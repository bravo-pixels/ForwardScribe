import { createHash } from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { archiveVault, clearAllData, loadVault, queueVaultTask, savePlainPlan, VaultStaleError } from '~/lib/vault-storage';
import { createEmptyPlan } from '~/lib/session-context';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockResolvedValue(null);
});

describe('saving', () => {
  it('sends the hash of the version it is based on, then moves on to what it wrote', async () => {
    const version = { hash: 'opened' };
    await savePlainPlan(createEmptyPlan('One', false), version);
    const [, first, options] = vi.mocked(invoke).mock.calls[0];
    expect(options).toEqual({ headers: { 'expected-vault': 'opened' } });
    expect(version.hash).toBe(sha256(first as Uint8Array));

    await savePlainPlan(createEmptyPlan('Two', false), version);
    expect(vi.mocked(invoke).mock.calls[1][2]).toEqual({
      headers: { 'expected-vault': sha256(first as Uint8Array) },
    });
  });

  it('keeps the version and gives the reason when the write fails', async () => {
    const version = { hash: 'opened' };
    vi.mocked(invoke).mockRejectedValue({ reason: 'other', message: 'disk full' });
    await expect(savePlainPlan(createEmptyPlan('Test', false), version)).rejects.toThrow('disk full');
    expect(version.hash).toBe('opened');
  });

  it('reports a vault another device changed as stale', async () => {
    const version = { hash: 'opened' };
    vi.mocked(invoke).mockRejectedValue({ reason: 'changed', message: 'changed' });
    await expect(savePlainPlan(createEmptyPlan('Test', false), version)).rejects.toBeInstanceOf(VaultStaleError);
    expect(version.hash).toBe('opened');
  });
});

describe('loadVault', () => {
  it.each([
    ['too short', [1]],
    ['cut off in the middle of its header', [1, 1, 0]],
    ['not valid JSON', [1, 0, 123]],
  ])('reports a vault that is %s as damaged, not as missing', async (_, bytes) => {
    vi.mocked(invoke).mockResolvedValue(new Uint8Array(bytes).buffer);
    await expect(loadVault()).rejects.toThrow('damaged');
  });
});

describe('the vault queue', () => {
  it('runs one task at a time, in order, and carries on after a failure', async () => {
    const log: string[] = [];
    const task = (name: string, fails = false) => async () => {
      log.push(`${name} starts`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.push(`${name} ends`);
      if (fails) throw new Error(name);
    };
    const first = queueVaultTask(task('first', true));
    const second = queueVaultTask(task('second'));
    await expect(first).rejects.toThrow('first');
    await second;
    expect(log).toEqual(['first starts', 'first ends', 'second starts', 'second ends']);
  });

  it('makes a copy wait for the save before it', async () => {
    const save = () => queueVaultTask(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await savePlainPlan(createEmptyPlan('Test', false), { hash: 'opened' });
    });
    void save();
    await archiveVault();
    expect(vi.mocked(invoke).mock.calls.map(([cmd]) => cmd)).toEqual([
      'write_vault', 'archive_vault',
    ]);
  });
});

describe('deleting everything', () => {
  it('says which version it is deleting, and reports one that changed as stale', async () => {
    await clearAllData({ hash: 'opened' });
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('clear_vault', { expected: 'opened' });
    vi.mocked(invoke).mockRejectedValue({ reason: 'changed', message: 'changed' });
    await expect(clearAllData({ hash: 'opened' })).rejects.toBeInstanceOf(VaultStaleError);
  });
});
