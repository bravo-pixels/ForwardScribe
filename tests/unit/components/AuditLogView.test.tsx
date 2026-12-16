import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AuditLogView from '~/routes/audit';

// Mock dependencies
const mockSaveFileAs = vi.fn();
vi.mock('~/lib/save-file', () => ({
  saveFileAs: (...args: unknown[]) => mockSaveFileAs(...args),
}));

const mockConfirmAction = vi.fn();
vi.mock('~/lib/confirm-action', () => ({
  confirmAction: (...args: unknown[]) => mockConfirmAction(...args),
}));

const mockShowToast = vi.fn();
vi.mock('~/lib/toast-context', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock('~/components/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="layout">{children}</div>
}));

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({
    t: (key: string) => key // Just return the translation key for assertions
  })
}));

const mockUpdatePlan = vi.fn();

vi.mock('~/hooks/usePlanUpdater', () => ({
  usePlanUpdater: () => ({ updatePlan: mockUpdatePlan }),
}));

const mockLogs = [
  { id: '1', action: 'user_update', details: 'Updated contacts', timestamp: '2026-03-09T10:00:00.000Z', changes: ['contacts: added 1'] },
  { id: '2', action: 'system_encrypt', details: 'Encrypted vault', timestamp: '2026-03-09T11:00:00.000Z' },
  { id: '3', action: 'unlock', details: 'Unlocked binder', timestamp: '2026-03-09T12:00:00.000Z' }
];

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({
    plan: {
      version: 1,
      id: 'test',
      auditLogs: mockLogs
    }
  })
}));

describe('AuditLogView Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders all audit logs initially', () => {
    render(<AuditLogView />);
    
    // Sort order in component is newest first (descending timestamp)
    // So order should be Unlocked binder, Encrypted vault, Updated contacts
    expect(screen.getByText('Unlocked binder')).toBeInTheDocument();
    expect(screen.getByText('Encrypted vault')).toBeInTheDocument();
    expect(screen.getByText('Updated contacts')).toBeInTheDocument();
  });

  it('offers the CSV through Save As', async () => {
    mockSaveFileAs.mockResolvedValue(true);
    render(<AuditLogView />);

    fireEvent.click(screen.getByText('auditLog.exportCsv'));

    await waitFor(() => expect(mockSaveFileAs).toHaveBeenCalledTimes(1));
    const [filename, bytes] = mockSaveFileAs.mock.calls[0];
    expect(filename).toBe('forward-scribe-audit-log.csv');
    const csv = new TextDecoder().decode(bytes);
    expect(csv.split('\n')[0]).toBe('Timestamp,Action,Details,Changes');
    expect(csv).toContain('"Updated contacts"');
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('shows an error when the CSV cannot be written', async () => {
    mockSaveFileAs.mockRejectedValue(new Error('disk full'));
    render(<AuditLogView />);

    fireEvent.click(screen.getByText('auditLog.exportCsv'));

    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith('auditLog.exportFailed', 'error'));
  });

  it('filters logs by search query', () => {
    render(<AuditLogView />);
    
    const searchInput = screen.getByPlaceholderText('auditLog.searchPlaceholder');
    fireEvent.change(searchInput, { target: { value: 'contacts' } });

    // "Updated contacts" should be visible
    expect(screen.getByText('Updated contacts')).toBeInTheDocument();
    // "Unlocked binder" should be hidden
    expect(screen.queryByText('Unlocked binder')).not.toBeInTheDocument();
  });

  it('filters logs by action dropdown', () => {
    render(<AuditLogView />);
    
    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: 'system_encrypt' } });

    expect(screen.getByText('Encrypted vault')).toBeInTheDocument();
    expect(screen.queryByText('Unlocked binder')).not.toBeInTheDocument();
    expect(screen.queryByText('Updated contacts')).not.toBeInTheDocument();
  });

  it('renders changes array as bullets', () => {
    render(<AuditLogView />);
    expect(screen.getByText('contacts: added 1')).toBeInTheDocument();
  });

  it('clears all entries when confirmed', async () => {
    mockConfirmAction.mockResolvedValue(true);
    render(<AuditLogView />);

    fireEvent.click(screen.getByText('auditLog.clearAll'));

    expect(mockConfirmAction).toHaveBeenCalledWith('auditLog.clearConfirm');
    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan, successMessage, auditAction, auditDetails] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.auditLogs).toEqual([]);
    expect(successMessage).toBe('auditLog.clearedSuccess');
    expect(auditAction).toBe('audit_log_cleared');
    expect(auditDetails).toBe('auditLog.clearedDetails');
  });

  it('does not clear entries when the confirmation is declined', async () => {
    mockConfirmAction.mockResolvedValue(false);
    render(<AuditLogView />);

    fireEvent.click(screen.getByText('auditLog.clearAll'));

    await waitFor(() => expect(mockConfirmAction).toHaveBeenCalled());
    await Promise.resolve();
    expect(mockUpdatePlan).not.toHaveBeenCalled();
  });
});
