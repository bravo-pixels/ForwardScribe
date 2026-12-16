import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Contacts from '~/routes/contacts';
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
    contacts: [
      { id: 'c1', name: 'Normal Norm', relationship: '', phone: '', email: '', notes: '', notifyBeforeSocial: false, order: 0, sensitivity: 'normal' },
      { id: 'c2', name: 'Secret Sue', relationship: '', phone: '', email: '', notes: '', notifyBeforeSocial: false, order: 1, sensitivity: 'high' },
    ],
    willTestaments: { estateContacts: [], assets: [] },
    notificationPlan: { orderedContactIds: ['c1', 'c2'], socialMediaDrafts: [], privateMessageDraft: '' },
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Contacts sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows a high-sensitivity badge only on the flagged contact', () => {
    render(<Contacts />);
    expect(screen.getByText('Secret Sue').closest('div')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Normal Norm').closest('div')?.textContent).not.toContain('sensitivity.badgeHigh');
  });

  it('saves a new contact with the sensitivity chosen in the modal', async () => {
    render(<Contacts />);
    fireEvent.click(screen.getAllByText('contacts.addContact')[0]);

    const nameInput = document.querySelectorAll('input')[0] as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'New Person' } });

    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: 'high' } });

    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const added = updatedPlan.contacts.find((c: any) => c.name === 'New Person');
    expect(added.sensitivity).toBe('high');
  });
});
