import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ConflictGate } from '~/components/ConflictGate';
import { Modal } from '~/components/Modal';

const mockListConflicts = vi.fn();
const mockResolveConflict = vi.fn();
const mockConfirmAction = vi.fn();
vi.mock('~/lib/confirm-action', () => ({ confirmAction: (text: string) => mockConfirmAction(text) }));

vi.mock('~/lib/vault-storage', () => ({
  listConflicts: () => mockListConflicts(),
  VAULT_FILENAME: 'vault.enc',
}));

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

const mockRefreshFirstRunStatus = vi.fn();
let mockIsLocked = true;
let mockHasUnsavedChanges = false;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({
    vaultDirConfigured: true,
    isLocked: mockIsLocked,
    refreshFirstRunStatus: mockRefreshFirstRunStatus,
    hasUnsavedChanges: mockHasUnsavedChanges,
    resolveVaultConflict: (...args: unknown[]) => mockResolveConflict(...args),
  }),
}));

const conflictFile = { filename: 'vault.sync-conflict-20260723-132257-7SOSXEG.enc', mtime: 1753236359, size: 35235 };

describe('ConflictGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsLocked = true;
    mockHasUnsavedChanges = false;
  });

  it('blocks children and shows the resolution screen when a conflict file exists', async () => {
    mockListConflicts.mockResolvedValue([conflictFile]);

    render(
      <ConflictGate>
        <div data-testid="app-content">app</div>
      </ConflictGate>
    );

    await waitFor(() => expect(screen.getByText(conflictFile.filename)).toBeInTheDocument());
    expect(screen.queryByTestId('app-content')).not.toBeInTheDocument();
  });

  // Regression test: resolving a conflict promotes a real vault.enc, but the pre-unlock
  // first-run check may have already run (and cached "no vault yet") before the conflict
  // was resolved. Without a refresh, the app would then show "create a new binder" over
  // a vault.enc that just came into existence, and submitting it overwrites real data.
  it('refreshes the first-run check after resolving a conflict while still locked', async () => {
    mockIsLocked = true;
    mockListConflicts.mockResolvedValueOnce([conflictFile]).mockResolvedValueOnce([]);
    mockResolveConflict.mockResolvedValue(true);

    render(
      <ConflictGate>
        <div data-testid="app-content">app</div>
      </ConflictGate>
    );

    await waitFor(() => expect(screen.getByText(conflictFile.filename)).toBeInTheDocument());

    fireEvent.click(screen.getByText('conflict.resolveButton'));

    await waitFor(() => expect(screen.getByTestId('app-content')).toBeInTheDocument());
    expect(mockResolveConflict).toHaveBeenCalledWith(conflictFile.filename, [], expect.any(Function));
    expect(mockRefreshFirstRunStatus).toHaveBeenCalledTimes(1);
  });

  it('does not refresh the first-run check if resolution happens after unlock', async () => {
    mockIsLocked = false;
    mockListConflicts.mockResolvedValueOnce([conflictFile]).mockResolvedValueOnce([]);
    mockResolveConflict.mockResolvedValue(true);

    render(
      <ConflictGate>
        <div data-testid="app-content">app</div>
      </ConflictGate>
    );

    await waitFor(() => expect(screen.getByText(conflictFile.filename)).toBeInTheDocument());

    fireEvent.click(screen.getByText('conflict.resolveButton'));

    await waitFor(() => expect(screen.getByTestId('app-content')).toBeInTheDocument());
    expect(mockRefreshFirstRunStatus).not.toHaveBeenCalled();
  });

  it('hides an unlocked app without unmounting it, so a half-filled form survives', async () => {
    mockIsLocked = false;
    mockListConflicts.mockResolvedValue([conflictFile]);
    const onEscape = vi.fn();
    window.addEventListener('keydown', onEscape);
    render(<ConflictGate><input data-testid="field" /></ConflictGate>);

    await screen.findByText(conflictFile.filename);
    expect(screen.getByTestId('field').parentElement).toHaveClass('hidden');
    // Escape would close the hidden form.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onEscape).not.toHaveBeenCalled();
    window.removeEventListener('keydown', onEscape);
  });

  it('keeps Escape from closing a form behind the conflict screen', async () => {
    mockIsLocked = false;
    mockListConflicts.mockResolvedValue([conflictFile]);
    const onClose = vi.fn();
    render(<ConflictGate><Modal isOpen onClose={onClose} title="Form">fields</Modal></ConflictGate>);

    await screen.findByText(conflictFile.filename);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('warns about unsaved changes, and stays open when the user backs out', async () => {
    mockIsLocked = false;
    mockHasUnsavedChanges = true;
    mockListConflicts.mockResolvedValue([conflictFile]);
    mockConfirmAction.mockResolvedValue(false);
    mockResolveConflict.mockImplementation((_keep, _reject, confirmDiscard) => confirmDiscard());
    render(<ConflictGate><div /></ConflictGate>);

    expect(await screen.findByText('conflict.unsavedNote')).toBeInTheDocument();
    fireEvent.click(screen.getByText('conflict.resolveButton'));
    await waitFor(() => expect(mockConfirmAction).toHaveBeenCalledWith('conflict.discardConfirm'));
    await waitFor(() => expect(screen.getByText('conflict.resolveButton')).toBeEnabled());
    expect(mockListConflicts).toHaveBeenCalledTimes(1);
  });
});
