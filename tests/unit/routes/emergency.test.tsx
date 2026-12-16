import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Emergency from '~/routes/emergency';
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
    emergency: {
      meetingLocations: [{ id: 'l1', name: 'Secret Spot', address: '', notes: '', sensitivity: 'high' }],
      utilityShutoffNotes: 'shutoff instructions',
      utilityShutoffNotesSensitivity: 'normal',
      emergencyContacts: [{ id: 'c1', name: 'Secret Contact', relationship: '', phone: '555', notes: '', sensitivity: 'high' }],
      grabList: [{ id: 'g1', item: 'Secret Item', location: '', priority: 1, sensitivity: 'high' }],
      generalNotes: 'general notes',
      generalNotesSensitivity: 'normal',
    },
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Emergency sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows high-sensitivity badges on meeting locations, contacts, and grab-list items', () => {
    render(<Emergency />);
    expect(screen.getByText('Secret Spot').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Secret Contact').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Secret Item').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
  });

  it('keeps the Utility Shutoffs Save button disabled until sensitivity or text changes', () => {
    render(<Emergency />);
    const saveButtons = screen.getAllByText('common.save');
    expect(saveButtons[0].closest('button')).toBeDisabled();

    fireEvent.click(document.getElementById('utilityShutoffNotesSensitivity')!);
    expect(saveButtons[0].closest('button')).not.toBeDisabled();
  });

  it('includes the toggled sensitivity in the Utility Shutoffs save payload', async () => {
    render(<Emergency />);
    fireEvent.click(document.getElementById('utilityShutoffNotesSensitivity')!);
    fireEvent.click(screen.getAllByText('common.save')[0]);

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.emergency.utilityShutoffNotesSensitivity).toBe('high');
    expect(updatedPlan.emergency.utilityShutoffNotes).toBe('shutoff instructions');
  });

  it('includes the toggled sensitivity in the General Emergency Notes save payload', async () => {
    render(<Emergency />);
    fireEvent.click(document.getElementById('emergencyGeneralNotesSensitivity')!);
    const saveButtons = screen.getAllByText('common.save');
    fireEvent.click(saveButtons[saveButtons.length - 1]);

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.emergency.generalNotesSensitivity).toBe('high');
    expect(updatedPlan.emergency.generalNotes).toBe('general notes');
  });
});
