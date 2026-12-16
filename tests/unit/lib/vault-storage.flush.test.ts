import { describe, it, expect, vi, beforeEach } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { archiveVault, flushPendingVaultWrite, savePlainPlan } from '~/lib/vault-storage';
import { createEmptyPlan } from '~/lib/session-context';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const writeVaultCalls = () => vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'write_vault');

describe('flushPendingVaultWrite', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue(null);
  });

  it('reports success when there is nothing to write', async () => {
    await expect(flushPendingVaultWrite()).resolves.toBe(true);
  });

  it('writes a pending save immediately and reports success', async () => {
    await savePlainPlan(createEmptyPlan('Test', false));
    await expect(flushPendingVaultWrite()).resolves.toBe(true);
    expect(writeVaultCalls()).toHaveLength(1);
  });

  it('reports failure when the write fails, rather than only logging it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await savePlainPlan(createEmptyPlan('Test', false));
    vi.mocked(invoke).mockRejectedValue('disk full');
    await expect(flushPendingVaultWrite()).resolves.toBe(false);
  });
});

describe('archiveVault', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue(null);
  });

  it('flushes the latest edit before copying', async () => {
    await savePlainPlan(createEmptyPlan('Test', false));
    await archiveVault();
    const commands = vi.mocked(invoke).mock.calls.map(([cmd]) => cmd);
    expect(commands.indexOf('write_vault')).toBeLessThan(commands.indexOf('archive_vault'));
  });

  it('refuses to copy when the latest edit could not be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await savePlainPlan(createEmptyPlan('Test', false));
    vi.mocked(invoke).mockRejectedValue('disk full');
    await expect(archiveVault()).rejects.toThrow();
    expect(vi.mocked(invoke).mock.calls.map(([cmd]) => cmd)).not.toContain('archive_vault');
  });
});
