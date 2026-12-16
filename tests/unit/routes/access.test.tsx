import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Access from '~/routes/access';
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
    access: {
      primaryEmails: [
        { id: 'e1', email: 'normal@example.com', provider: '', notes: '', sensitivity: 'normal' },
        { id: 'e2', email: 'secret@example.com', provider: '', notes: '', sensitivity: 'high' },
      ],
      passwordManagerNotes: 'in a safe',
      passwordManagerNotesSensitivity: 'normal',
      twoFANotes: '',
      twoFANotesSensitivity: 'normal',
      devices: [],
      networkInfrastructure: [],
      iotDevices: [],
    },
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Access sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows a high-sensitivity badge only on the flagged email', () => {
    render(<Access />);
    expect(screen.getByText('secret@example.com').closest('div')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('normal@example.com').closest('div')?.textContent).not.toContain('sensitivity.badgeHigh');
  });

  it('saves a new email with the sensitivity chosen in the modal', async () => {
    render(<Access />);
    fireEvent.click(screen.getByText('access.addEmail'));

    const emailInput = document.querySelector('input[type="email"]') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'new@example.com' } });

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[selects.length - 1], { target: { value: 'high' } });

    const saveButtons = screen.getAllByText('common.save');
    fireEvent.click(saveButtons[saveButtons.length - 1]);

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const added = updatedPlan.access.primaryEmails.find((e: any) => e.email === 'new@example.com');
    expect(added.sensitivity).toBe('high');
  });

  it('keeps the standalone-field Save button disabled until sensitivity or text changes', () => {
    render(<Access />);
    const saveButtons = screen.getAllByText('common.save');
    // First standalone Save button is Password Manager's; unchanged draft should be disabled.
    expect(saveButtons[0].closest('button')).toBeDisabled();

    fireEvent.click(document.getElementById('passwordManagerNotesSensitivity')!);
    expect(saveButtons[0].closest('button')).not.toBeDisabled();
  });

  it('includes the toggled sensitivity in the standalone-field save payload', async () => {
    render(<Access />);
    fireEvent.click(document.getElementById('passwordManagerNotesSensitivity')!);
    fireEvent.click(screen.getAllByText('common.save')[0]);

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.access.passwordManagerNotesSensitivity).toBe('high');
    expect(updatedPlan.access.passwordManagerNotes).toBe('in a safe');
  });
});
