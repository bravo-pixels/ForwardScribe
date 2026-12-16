import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Export from '~/routes/export';
import { createEmptyPlan } from '~/lib/session-context';
import type { Plan } from '~/types';

vi.mock('~/components/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({
    t: (key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${JSON.stringify(vars)})` : key),
  }),
}));

const mockGeneratePDF = vi.fn();
vi.mock('~/lib/pdf-generator', async () => {
  const actual = await vi.importActual<typeof import('~/lib/pdf-generator')>('~/lib/pdf-generator');
  return { ...actual, generatePDF: (...args: unknown[]) => mockGeneratePDF(...args) };
});

const mockSaveFileAs = vi.fn();
vi.mock('~/lib/save-file', () => ({
  saveFileAs: (...args: unknown[]) => mockSaveFileAs(...args),
}));

vi.mock('~/lib/crypto', async () => {
  const actual = await vi.importActual<typeof import('~/lib/crypto')>('~/lib/crypto');
  return {
    ...actual,
    encryptPlan: async (...args: unknown[]) => {
      mockEncryptPlan(...args);
      return { ciphertext: 'encrypted-content' };
    },
    decryptPlan: (...args: unknown[]) => mockDecryptPlan(...args),
  };
});

const mockDecryptPlan = vi.fn();
const mockEncryptPlan = vi.fn();
const mockConfirmAction = vi.fn();
vi.mock('~/lib/confirm-action', () => ({
  confirmAction: (...args: unknown[]) => mockConfirmAction(...args),
}));

const mockArchiveVault = vi.fn();
const mockFlush = vi.fn();
vi.mock('~/lib/vault-storage', () => ({
  archiveVault: () => mockArchiveVault(),
  flushPendingVaultWrite: () => mockFlush(),
}));

const mockMessage = vi.fn();
vi.mock('@tauri-apps/plugin-dialog', () => ({
  message: (...args: unknown[]) => mockMessage(...args),
}));

const mockSavePlan = vi.fn();
let currentPlan: Plan;
let currentVaultIterations: number | null = null;

vi.mock('~/lib/session-context', async () => {
  const actual = await vi.importActual<typeof import('~/lib/session-context')>('~/lib/session-context');
  return { ...actual, useSession: () => ({ plan: currentPlan, savePlan: mockSavePlan, vaultIterations: currentVaultIterations }) };
});

function planWithHighContent(): Plan {
  const plan = createEmptyPlan('Test', false);
  plan.financial.bankAccounts = [
    { id: 'b1', institution: 'Hidden A', accountType: '', accountNumber: '', routingNumber: '', contactInfo: '', notes: '', sensitivity: 'high' },
    { id: 'b2', institution: 'Hidden B', accountType: '', accountNumber: '', routingNumber: '', contactInfo: '', notes: '', sensitivity: 'high' },
    { id: 'b3', institution: 'Shown', accountType: '', accountNumber: '', routingNumber: '', contactInfo: '', notes: '', sensitivity: 'normal' },
  ];
  plan.documents = [
    { id: 'd1', title: 'Hidden doc', locationType: 'physical', location: '', details: '', notes: '', sensitivity: 'high' },
  ];
  plan.securityRecovery.backupCodes = 'codes';
  plan.securityRecovery.backupCodesSensitivity = 'high';
  return plan;
}

const block = (section: string) => screen.queryByTestId(`high-sensitivity-${section}`);
const checkbox = (section: string) => document.getElementById(`include-high-${section}`) as HTMLInputElement;

describe('Export: per-section high-sensitivity summary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGeneratePDF.mockResolvedValue(true);
    currentPlan = planWithHighContent();
  });

  it('shows one block per section with high-sensitivity content, and none for other sections', () => {
    render(<Export />);
    expect(block('financial')).toBeInTheDocument();
    expect(block('documents')).toBeInTheDocument();
    expect(block('securityRecovery')).toBeInTheDocument();
    for (const section of ['contacts', 'access', 'accounts', 'willTestaments', 'emergency', 'physicalSecurity', 'home', 'notes']) {
      expect(block(section)).not.toBeInTheDocument();
    }
    expect(block('financial')!.textContent).toContain('export.highSensitivity.countOther({"count":2})');
    expect(block('documents')!.textContent).toContain('export.highSensitivity.countOne');
    expect(block('securityRecovery')!.textContent).toContain('export.highSensitivity.countOne');
  });

  it('defaults every section to excluded (unchecked)', () => {
    render(<Export />);
    for (const section of ['financial', 'documents', 'securityRecovery']) {
      expect(checkbox(section).checked).toBe(false);
      expect(block(section)!.textContent).toContain('export.highSensitivity.willBeExcluded');
    }
  });

  it('shows no summary at all when nothing is high-sensitivity', () => {
    currentPlan = createEmptyPlan('Test', false);
    render(<Export />);
    expect(screen.queryByText('export.highSensitivity.title')).not.toBeInTheDocument();
  });

  it('checkboxes are independent, and the PDF gets exactly the chosen per-section map', async () => {
    render(<Export />);
    fireEvent.click(checkbox('financial'));
    expect(checkbox('financial').checked).toBe(true);
    expect(checkbox('documents').checked).toBe(false);
    expect(checkbox('securityRecovery').checked).toBe(false);
    expect(block('financial')!.textContent).toContain('export.highSensitivity.willBeIncluded');

    fireEvent.click(screen.getByText('export.generatePDF'));
    await waitFor(() => expect(mockSavePlan).toHaveBeenCalledTimes(1));
    expect(mockGeneratePDF).toHaveBeenCalledWith(currentPlan, { financial: true });
  });

  it('logs the per-section choice as structured audit detail', async () => {
    render(<Export />);
    fireEvent.click(checkbox('documents'));
    fireEvent.click(screen.getByText('export.generatePDF'));

    await waitFor(() => expect(mockSavePlan).toHaveBeenCalledTimes(1));
    const [savedPlan, action, details, changes] = mockSavePlan.mock.calls[0];
    expect(savedPlan.lastPdfExport).toBeTruthy();
    expect(action).toBe('export_pdf');
    expect(details).toBe('Exported PDF document (high-sensitivity content included for 1 of 3 sections)');
    expect(changes).toEqual([
      'navigation.documents: 1 high-sensitivity item included',
      'navigation.financial: 2 high-sensitivity items excluded',
      'navigation.securityRecovery: 1 high-sensitivity item excluded',
    ]);
  });

  it('logs that there was no high-sensitivity content to decide on', async () => {
    currentPlan = createEmptyPlan('Test', false);
    render(<Export />);
    fireEvent.click(screen.getByText('export.generatePDF'));

    await waitFor(() => expect(mockSavePlan).toHaveBeenCalledTimes(1));
    const [, action, details, changes] = mockSavePlan.mock.calls[0];
    expect(action).toBe('export_pdf');
    expect(details).toBe('Exported PDF document (no high-sensitivity content)');
    expect(changes).toBeUndefined();
    expect(mockGeneratePDF).toHaveBeenCalledWith(currentPlan, {});
  });
});

describe('Export: restoring a backup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = createEmptyPlan('Current', false);
    mockDecryptPlan.mockResolvedValue(createEmptyPlan('Restored', false));
    mockConfirmAction.mockResolvedValue(true);
    mockArchiveVault.mockResolvedValue(undefined);
    mockSavePlan.mockResolvedValue(undefined);
    mockFlush.mockResolvedValue(true);
    mockMessage.mockResolvedValue('Ok');
  });

  const startImport = (backup: unknown = { version: 1, data: { encrypted: true } }) => {
    fireEvent.click(screen.getByText('export.selectBackupFile'));
    const file = { name: 'backup.json', text: async () => JSON.stringify(backup) };
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: 'passphrase' } });
    fireEvent.click(screen.getByText('export.modal.import'));
  };

  it('restores a version 2 backup with the round count it records', async () => {
    render(<Export />);
    startImport({ version: 2, data: { encrypted: 'e', iv: 'i', salt: 's', iterations: 600000 } });

    await waitFor(() => expect(mockSavePlan).toHaveBeenCalledTimes(1));
    expect(mockDecryptPlan).toHaveBeenCalledWith({ encrypted: 'e', iv: 'i', salt: 's', iterations: 600000 }, 'passphrase');
  });

  it('ignores a round count in a version 1 backup, which always used 100,000', async () => {
    render(<Export />);
    startImport({ version: 1, data: { encrypted: 'e', iv: 'i', salt: 's', iterations: 1 } });

    await waitFor(() => expect(mockSavePlan).toHaveBeenCalledTimes(1));
    expect(mockDecryptPlan).toHaveBeenCalledWith({ encrypted: 'e', iv: 'i', salt: 's', iterations: undefined }, 'passphrase');
  });

  it('says a backup from a newer version needs a newer version, and changes nothing', async () => {
    render(<Export />);
    startImport({ version: 3, data: { encrypted: 'e', iv: 'i', salt: 's' } });

    expect(await screen.findAllByText('export.errors.backupFromNewerVersion')).not.toHaveLength(0);
    expect(mockDecryptPlan).not.toHaveBeenCalled();
    expect(mockArchiveVault).not.toHaveBeenCalled();
  });

  it('rejects a version 2 backup with no round count as invalid', async () => {
    render(<Export />);
    startImport({ version: 2, data: { encrypted: 'e', iv: 'i', salt: 's' } });

    expect(await screen.findAllByText('export.errors.invalidBackupFormat')).not.toHaveLength(0);
    expect(mockDecryptPlan).not.toHaveBeenCalled();
  });

  it('asks first, keeps a copy of the current vault, then replaces it', async () => {
    render(<Export />);
    startImport();

    await waitFor(() => expect(mockSavePlan).toHaveBeenCalledTimes(1));
    expect(mockConfirmAction).toHaveBeenCalledWith('export.replaceConfirm');
    expect(mockArchiveVault.mock.invocationCallOrder[0]).toBeLessThan(mockSavePlan.mock.invocationCallOrder[0]);
    expect(mockSavePlan.mock.calls[0][0].title).toBe('Restored');
    expect(await screen.findByText('export.importSuccess')).toBeInTheDocument();
  });

  it('announces completion in a native dialog, only after the restore has reached the disk', async () => {
    render(<Export />);
    startImport();

    await waitFor(() => expect(mockMessage).toHaveBeenCalledTimes(1));
    expect(mockFlush.mock.invocationCallOrder[0]).toBeLessThan(mockMessage.mock.invocationCallOrder[0]);
    expect(mockMessage).toHaveBeenCalledWith(
      'export.restoreCompleteMessage({"file":"backup.json"})',
      { title: 'export.restoreCompleteTitle', kind: 'info' }
    );
  });

  it('reports a failure, and never says complete, when the restore cannot be written', async () => {
    mockFlush.mockResolvedValue(false);
    render(<Export />);
    startImport();

    expect((await screen.findAllByText('export.errors.restoreNotSaved')).length).toBeGreaterThan(0);
    expect(mockMessage).not.toHaveBeenCalled();
    expect(screen.queryByText('export.importSuccess')).not.toBeInTheDocument();
  });

  it('still confirms on the page if the completion dialog cannot be shown', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockMessage.mockRejectedValue(new Error('dialog unavailable'));
    render(<Export />);
    startImport();

    expect(await screen.findByText('export.importSuccess')).toBeInTheDocument();
    await waitFor(() => expect(mockMessage).toHaveBeenCalled());
    expect(screen.queryByText('dialog unavailable')).not.toBeInTheDocument();
  });

  it('changes nothing when the confirmation is declined', async () => {
    mockConfirmAction.mockResolvedValue(false);
    render(<Export />);
    startImport();

    await waitFor(() => expect(mockConfirmAction).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText('export.modal.import')).toBeInTheDocument());
    expect(mockArchiveVault).not.toHaveBeenCalled();
    expect(mockSavePlan).not.toHaveBeenCalled();
  });

  it('does not replace the vault when the copy cannot be made', async () => {
    mockArchiveVault.mockRejectedValue(new Error('disk full'));
    render(<Export />);
    startImport();

    expect((await screen.findAllByText('export.errors.archiveFailed')).length).toBeGreaterThan(0);
    expect(mockSavePlan).not.toHaveBeenCalled();
  });

  it('checks the passphrase before asking anything', async () => {
    mockDecryptPlan.mockRejectedValue(new Error('bad passphrase'));
    render(<Export />);
    startImport();

    expect((await screen.findAllByText('bad passphrase')).length).toBeGreaterThan(0);
    expect(mockConfirmAction).not.toHaveBeenCalled();
  });

  it('explains a decryption failure in the dialog, and nothing else', async () => {
    mockDecryptPlan.mockRejectedValue(new Error('Incorrect passphrase or corrupted data'));
    render(<Export />);
    startImport();

    expect(await screen.findByText('help.sections.faq.decryptFailureSummary')).toBeInTheDocument();
  });

  it('does not show the decryption guidance for other import errors', async () => {
    mockDecryptPlan.mockRejectedValue(new Error('something else'));
    render(<Export />);
    startImport();

    await screen.findAllByText('something else');
    expect(screen.queryByText('help.sections.faq.decryptFailureSummary')).not.toBeInTheDocument();
  });

  it('lets the backup passphrase be revealed', () => {
    render(<Export />);
    fireEvent.click(screen.getByText('export.selectBackupFile'));

    const input = document.querySelector('input[type="password"]')!;
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input).toHaveAttribute('type', 'text');
  });
});

describe('Export: only a file that was actually written counts as exported', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGeneratePDF.mockResolvedValue(true);
    mockSaveFileAs.mockResolvedValue(true);
    currentPlan = createEmptyPlan('Test', false);
  });

  const createBackup = async () => {
    fireEvent.click(screen.getByText('export.createBackup'));
    fillBackupPassphrases('passphrase', 'passphrase');
    fireEvent.click(screen.getByText('export.modal.export'));
  };

  const fillBackupPassphrases = (passphrase: string, confirmation: string) => {
    const [passphraseInput, confirmInput] = Array.from(document.querySelectorAll('input[type="password"]'));
    fireEvent.change(passphraseInput, { target: { value: passphrase } });
    fireEvent.change(confirmInput, { target: { value: confirmation } });
  };

  it('refuses to create a backup when the passphrases differ, because a typo would make it unrestorable', async () => {
    render(<Export />);
    fireEvent.click(screen.getByText('export.createBackup'));
    fillBackupPassphrases('passphrase', 'passphrasf');
    fireEvent.click(screen.getByText('export.modal.export'));

    expect((await screen.findAllByText('export.errors.passphraseMismatch')).length).toBeGreaterThan(0);
    expect(mockSaveFileAs).not.toHaveBeenCalled();
    expect(mockSavePlan).not.toHaveBeenCalled();
  });

  it('refuses to create a backup when the passphrase has not been confirmed', async () => {
    render(<Export />);
    fireEvent.click(screen.getByText('export.createBackup'));
    fillBackupPassphrases('passphrase', '');
    fireEvent.click(screen.getByText('export.modal.export'));

    expect((await screen.findAllByText('export.errors.passphraseMismatch')).length).toBeGreaterThan(0);
    expect(mockSaveFileAs).not.toHaveBeenCalled();
  });

  it('lets each backup passphrase field be revealed', () => {
    render(<Export />);
    fireEvent.click(screen.getByText('export.createBackup'));
    fillBackupPassphrases('first-value', 'second-value');
    expect(screen.getByDisplayValue('first-value')).toHaveAttribute('type', 'password');
    expect(screen.getByDisplayValue('second-value')).toHaveAttribute('type', 'password');

    const showButtons = screen.getAllByRole('button', { name: 'Show password' });
    expect(showButtons).toHaveLength(2);
    showButtons.forEach(button => fireEvent.click(button));

    expect(screen.getByDisplayValue('first-value')).toHaveAttribute('type', 'text');
    expect(screen.getByDisplayValue('second-value')).toHaveAttribute('type', 'text');
  });

  it('starts with empty passphrase fields each time the dialog opens', () => {
    render(<Export />);
    fireEvent.click(screen.getByText('export.createBackup'));
    fillBackupPassphrases('passphrase', 'passphrase');
    fireEvent.click(screen.getByText('export.modal.cancel'));
    fireEvent.click(screen.getByText('export.createBackup'));

    Array.from(document.querySelectorAll('input[type="password"]')).forEach(input => {
      expect(input).toHaveValue('');
    });
  });

  it('confirms and records the PDF export once it has been saved', async () => {
    render(<Export />);
    fireEvent.click(screen.getByText('export.generatePDF'));

    expect(await screen.findByText('export.success.pdfExported')).toBeInTheDocument();
    expect(mockSavePlan).toHaveBeenCalledTimes(1);
  });

  it('records nothing and clears any earlier confirmation when the PDF Save As is canceled', async () => {
    render(<Export />);
    fireEvent.click(screen.getByText('export.generatePDF'));
    await screen.findByText('export.success.pdfExported');
    mockSavePlan.mockClear();

    mockGeneratePDF.mockResolvedValue(false);
    fireEvent.click(screen.getByText('export.generatePDF'));

    await waitFor(() => expect(screen.queryByText('export.success.pdfExported')).not.toBeInTheDocument());
    expect(mockSavePlan).not.toHaveBeenCalled();
  });

  it('shows an error and records nothing when the PDF cannot be written', async () => {
    mockGeneratePDF.mockRejectedValue(new Error('disk full'));
    render(<Export />);
    fireEvent.click(screen.getByText('export.generatePDF'));

    expect(await screen.findByText('export.errors.pdfFailed')).toBeInTheDocument();
    expect(mockSavePlan).not.toHaveBeenCalled();
  });

  it('makes a version 1 backup from a vault that has not been upgraded, so 1.2.1 can restore it', async () => {
    currentVaultIterations = 100000;
    render(<Export />);
    await createBackup();

    await screen.findByText('export.success.encryptedExported');
    expect(mockEncryptPlan).toHaveBeenCalledWith(currentPlan, 'passphrase', 100000);
    expect(JSON.parse(new TextDecoder().decode(mockSaveFileAs.mock.calls[0][1])).version).toBe(1);
  });

  it('makes a version 2 backup at 600,000 rounds from an upgraded vault', async () => {
    currentVaultIterations = 600000;
    render(<Export />);
    await createBackup();

    await screen.findByText('export.success.encryptedExported');
    expect(mockEncryptPlan).toHaveBeenCalledWith(currentPlan, 'passphrase', 600000);
    expect(JSON.parse(new TextDecoder().decode(mockSaveFileAs.mock.calls[0][1])).version).toBe(2);
    currentVaultIterations = null;
  });

  it('offers the encrypted backup through Save As, then confirms and records it', async () => {
    render(<Export />);
    await createBackup();

    expect(await screen.findByText('export.success.encryptedExported')).toBeInTheDocument();
    const [filename, bytes] = mockSaveFileAs.mock.calls[0];
    expect(filename).toMatch(/^forwardscribe-encrypted-\d{4}-\d{2}-\d{2}\.json$/);
    const backup = JSON.parse(new TextDecoder().decode(bytes));
    expect(backup.version).toBe(1);
    expect(backup.data).toEqual({ ciphertext: 'encrypted-content' });
    expect(mockSavePlan).toHaveBeenCalledWith(currentPlan, 'export_json', 'Exported encrypted JSON backup');
  });

  it('records nothing and keeps the dialog open when the backup Save As is canceled', async () => {
    mockSaveFileAs.mockResolvedValue(false);
    render(<Export />);
    await createBackup();

    await waitFor(() => expect(mockSaveFileAs).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText('export.modal.export')).toBeInTheDocument());
    expect(screen.queryByText('export.success.encryptedExported')).not.toBeInTheDocument();
    expect(mockSavePlan).not.toHaveBeenCalled();
  });

  it('shows an error and records nothing when the backup cannot be written', async () => {
    mockSaveFileAs.mockRejectedValue(new Error('disk full'));
    render(<Export />);
    await createBackup();

    expect((await screen.findAllByText('export.errors.exportFailed')).length).toBeGreaterThan(0);
    expect(mockSavePlan).not.toHaveBeenCalled();
  });
});
