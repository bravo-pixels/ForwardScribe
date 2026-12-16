import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SessionProvider, useSession, rebaseEdit } from '~/lib/session-context';
import type { Plan } from '~/types';

const mockSavePlainPlan = vi.fn();
const mockIsVaultUnchangedOnDisk = vi.fn();

vi.mock('~/lib/vault-storage', () => ({
  getVaultDir: async () => '/fake/vault',
  setVaultDir: vi.fn(),
  hasExistingPlan: async () => ({ exists: false, isEncrypted: false }),
  savePlainPlan: (...args: unknown[]) => mockSavePlainPlan(...args),
  loadPlainPlan: async () => null,
  loadEncryptedPlan: vi.fn(),
  saveEncryptedPlan: vi.fn(),
  clearAllData: vi.fn(),
  archiveVault: vi.fn(),
  isVaultUnchangedOnDisk: (...args: unknown[]) => mockIsVaultUnchangedOnDisk(...args),
  flushPendingVaultWrite: async () => true,
  VaultStaleError: class VaultStaleError extends Error {},
}));

// Two section cards on one page, each saving its own field the way the app's screens
// do: by copying the binder they were rendered with.
function Harness() {
  const { plan, createNewPlan, savePlan } = useSession();
  const saveField = (field: 'backupCodes' | 'recoveryNotes', value: string) =>
    plan && savePlan({ ...plan, securityRecovery: { ...plan.securityRecovery, [field]: value } }, 'user_update', `Saved ${field}`);
  return (
    <div>
      <div data-testid="codes">{plan?.securityRecovery.backupCodes ?? ''}</div>
      <div data-testid="notes">{plan?.securityRecovery.recoveryNotes ?? ''}</div>
      <button onClick={() => createNewPlan('Test')}>create</button>
      <button onClick={() => saveField('backupCodes', 'CODES')}>save codes</button>
      <button onClick={() => saveField('recoveryNotes', 'NOTES')}>save notes</button>
      <button onClick={() => plan && savePlan({ ...plan, title: 'Renamed' })}>rename</button>
    </div>
  );
}

const lastSaved = (): Plan => mockSavePlainPlan.mock.calls.at(-1)![0];

describe('quick consecutive saves', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mockSavePlainPlan.mockResolvedValue(undefined);
    // A disk check that takes a moment, as the real one does over Tauri's IPC.
    mockIsVaultUnchangedOnDisk.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(true), 30)));
    render(
      <SessionProvider>
        <Harness />
      </SessionProvider>
    );
    await waitFor(() => expect(screen.getByText('create')).toBeInTheDocument());
    fireEvent.click(screen.getByText('create'));
    await waitFor(() => expect(mockSavePlainPlan).toHaveBeenCalledTimes(1));
  });

  it('keeps both edits when two fields of one section are saved back to back', async () => {
    fireEvent.click(screen.getByText('save codes'));
    fireEvent.click(screen.getByText('save notes'));

    await waitFor(() => expect(mockSavePlainPlan).toHaveBeenCalledTimes(3));
    expect(lastSaved().securityRecovery.backupCodes).toBe('CODES');
    expect(lastSaved().securityRecovery.recoveryNotes).toBe('NOTES');
    await waitFor(() => expect(screen.getByTestId('codes').textContent).toBe('CODES'));
    expect(screen.getByTestId('notes').textContent).toBe('NOTES');
  });

  it('keeps the audit entry of each save', async () => {
    fireEvent.click(screen.getByText('save codes'));
    fireEvent.click(screen.getByText('save notes'));

    await waitFor(() => expect(mockSavePlainPlan).toHaveBeenCalledTimes(3));
    expect(lastSaved().auditLogs.map((log) => log.details)).toEqual([
      'New plan created',
      'Saved backupCodes',
      'Saved recoveryNotes',
    ]);
  });

  it('keeps both edits when different sections are saved back to back', async () => {
    fireEvent.click(screen.getByText('save codes'));
    fireEvent.click(screen.getByText('rename'));

    await waitFor(() => expect(mockSavePlainPlan).toHaveBeenCalledTimes(3));
    expect(lastSaved().securityRecovery.backupCodes).toBe('CODES');
    expect(lastSaved().title).toBe('Renamed');
  });

  it('writes saves in the order they were made', async () => {
    fireEvent.click(screen.getByText('save codes'));
    fireEvent.click(screen.getByText('save notes'));

    await waitFor(() => expect(mockSavePlainPlan).toHaveBeenCalledTimes(3));
    const [, first, second] = mockSavePlainPlan.mock.calls.map(([saved]) => saved as Plan);
    expect(first.securityRecovery.recoveryNotes).not.toBe('NOTES');
    expect(second.securityRecovery.recoveryNotes).toBe('NOTES');
  });
});

describe('rebaseEdit', () => {
  const shared = { a: 1 };
  const base = { title: 'Old', section: { x: 'x', y: 'y' }, list: [1], shared, removable: true };

  it('applies only what the edit changed on top of the latest binder', () => {
    const latest = { ...base, title: 'Newer', section: { ...base.section, y: 'Y' } };
    const edit = { ...base, section: { ...base.section, x: 'X' } };
    expect(rebaseEdit(base, edit, latest)).toEqual({ ...base, title: 'Newer', section: { x: 'X', y: 'Y' } });
  });

  it('replaces lists as a whole, and drops fields the edit removed', () => {
    const latest = { ...base, list: [1, 2] };
    const { removable: _removed, ...edit } = { ...base, list: [9] };
    expect(rebaseEdit(base, edit, latest)).toEqual({ title: 'Old', section: base.section, list: [9], shared });
  });

  it('returns the edit itself when nothing else is pending', () => {
    const edit = { ...base, title: 'New' };
    expect(rebaseEdit(base, edit, base)).toBe(edit);
  });
});
