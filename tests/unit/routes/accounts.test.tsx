import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Accounts from '~/routes/accounts';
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
    accounts: {
      subscriptions: [
        { id: 's1', name: 'Normal Sub', type: '', status: 'keep', notes: '', sensitivity: 'normal' },
        { id: 's2', name: 'Secret Sub', type: '', status: 'keep', notes: '', sensitivity: 'high' },
      ],
      cloudServices: [
        { id: 'c1', name: 'Secret Cloud', provider: '', status: 'keep', notes: '', sensitivity: 'high' },
      ],
      domains: [
        { id: 'd1', name: 'secret.com', registrar: '', expirationDate: '', notes: '', sensitivity: 'high' },
      ],
      hosting: [
        { id: 'h1', provider: 'Secret Host', accountName: '', renewalDate: '', notes: '', sensitivity: 'high' },
      ],
      socialMedia: [
        { id: 'sm1', platform: 'SecretGram', username: '', disposition: 'keep', notes: '', sensitivity: 'high' },
      ],
    },
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Accounts sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows a high-sensitivity badge only on the flagged subscription', () => {
    render(<Accounts />);
    expect(screen.getByText('Secret Sub').closest('div')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Normal Sub').closest('div')?.textContent).not.toContain('sensitivity.badgeHigh');
  });

  it('shows badges for cloud services, domains, hosting, and social media', () => {
    render(<Accounts />);
    expect(screen.getByText('Secret Cloud').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('secret.com').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Secret Host').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('SecretGram').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
  });

  it('saves a new subscription with the sensitivity chosen in the modal', async () => {
    render(<Accounts />);
    fireEvent.click(screen.getAllByText('common.add')[0]);

    const nameInput = document.querySelectorAll('input')[0] as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'New Sub' } });

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[selects.length - 1], { target: { value: 'high' } });

    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const added = updatedPlan.accounts.subscriptions.find((s: any) => s.name === 'New Sub');
    expect(added.sensitivity).toBe('high');
  });
});
