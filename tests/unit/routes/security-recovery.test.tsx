import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SecurityRecovery from '~/routes/security-recovery';
import type { Plan } from '~/types';

vi.mock('~/components/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

const mockUpdatePlan = vi.fn();
vi.mock('~/hooks/usePlanUpdater', () => ({
  usePlanUpdater: () => ({ updatePlan: mockUpdatePlan }),
}));

function makePlan(): Plan {
  return {
    securityRecovery: {
      securityQuestions: [
        { id: 'q1', question: 'Normal question', answer: '', notes: '', sensitivity: 'normal' },
        { id: 'q2', question: 'Secret question', answer: '', notes: '', sensitivity: 'high' },
      ],
      backupCodes: 'Existing codes',
      backupCodesSensitivity: 'normal',
      recoveryNotes: 'Existing recovery notes',
      recoveryNotesSensitivity: 'high',
    },
  } as unknown as Plan;
}

let currentPlan: Plan;

// The page has several Save buttons (the question modal plus one per standalone
// field); each is disabled until its own form is dirty, so exactly one is enabled.
function clickOnlyEnabledSave() {
  const enabled = screen.getAllByText('common.save')
    .map(el => el.closest('button') as HTMLButtonElement)
    .filter(b => !b.disabled);
  expect(enabled).toHaveLength(1);
  fireEvent.click(enabled[0]);
}

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Security & Recovery sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows a high-sensitivity badge only on the flagged question', () => {
    render(<SecurityRecovery />);
    expect(screen.getByText('Secret question').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Normal question').closest('.rounded-lg')?.textContent).not.toContain('sensitivity.badgeHigh');
  });

  it('saves a new security question with the sensitivity chosen in the modal', async () => {
    render(<SecurityRecovery />);
    fireEvent.click(screen.getByText('securityRecovery.addQuestion'));

    const questionInput = screen.getByText('securityRecovery.fields.securityQuestion').parentElement!.querySelector('input')!;
    fireEvent.change(questionInput, { target: { value: 'New question' } });

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[selects.length - 1], { target: { value: 'high' } });

    clickOnlyEnabledSave();

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const added = updatedPlan.securityRecovery.securityQuestions.find((q: any) => q.question === 'New question');
    expect(added.sensitivity).toBe('high');
  });

  it('shows the saved backup codes and recovery notes with their export checkboxes reflecting sensitivity', () => {
    render(<SecurityRecovery />);
    expect(screen.getByDisplayValue('Existing codes')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Existing recovery notes')).toBeInTheDocument();
    expect((document.getElementById('backupCodesSensitivity') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('recoveryNotesSensitivity') as HTMLInputElement).checked).toBe(false);
  });

  it('saves backup codes and their sensitivity only on explicit Save', async () => {
    render(<SecurityRecovery />);
    fireEvent.change(screen.getByDisplayValue('Existing codes'), { target: { value: 'New codes' } });
    fireEvent.click(document.getElementById('backupCodesSensitivity')!);
    expect(mockUpdatePlan).not.toHaveBeenCalled();

    clickOnlyEnabledSave();

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.securityRecovery.backupCodes).toBe('New codes');
    expect(updatedPlan.securityRecovery.backupCodesSensitivity).toBe('high');
    // The other standalone field is untouched.
    expect(updatedPlan.securityRecovery.recoveryNotes).toBe('Existing recovery notes');
    expect(updatedPlan.securityRecovery.recoveryNotesSensitivity).toBe('high');
  });

  it('saves recovery notes and their sensitivity only on explicit Save', async () => {
    render(<SecurityRecovery />);
    fireEvent.change(screen.getByDisplayValue('Existing recovery notes'), { target: { value: 'New notes' } });
    fireEvent.click(document.getElementById('recoveryNotesSensitivity')!);

    clickOnlyEnabledSave();

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.securityRecovery.recoveryNotes).toBe('New notes');
    expect(updatedPlan.securityRecovery.recoveryNotesSensitivity).toBe('normal');
    expect(updatedPlan.securityRecovery.backupCodes).toBe('Existing codes');
  });
});
