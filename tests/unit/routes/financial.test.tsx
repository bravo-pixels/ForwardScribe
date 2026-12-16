import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Financial from '~/routes/financial';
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

function emptyFinancial() {
  return {
    bankAccounts: [], investments: [], retirementAccounts: [], insurancePolicies: [],
    loansDebts: [], creditCards: [], safeDepositBoxes: [], financialAdvisors: [],
    accountants: [], residualIncome: [], cryptocurrency: [], taxDocuments: [],
  };
}

function makePlan(): Plan {
  return {
    financial: {
      ...emptyFinancial(),
      bankAccounts: [{ id: 'b1', institution: 'Secret Bank', accountType: '', accountNumber: '', routingNumber: '', contactInfo: '', notes: '', sensitivity: 'high' }],
      cryptocurrency: [{ id: 'c1', currencyType: 'Secret Coin', exchangeWalletProvider: '', accessInstructions: '', trustedContact: '', notes: '', sensitivity: 'high' }],
      accountants: [{ id: 'a1', name: 'Secret Accountant', company: '', phone: '', email: '', hasTaxHistoryAccess: false, yearsServiced: '', servicesProvided: '', notes: '', sensitivity: 'high' }],
      residualIncome: [{ id: 'r1', sourceName: 'Secret Royalty', platformPublisher: '', paymentFrequency: '', contactInfo: '', accessDetails: '', notes: '', sensitivity: 'high' }],
    },
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Financial sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows a high-sensitivity badge on flagged entries across categories (banks, crypto)', () => {
    render(<Financial />);
    expect(screen.getByText('Secret Bank').closest('.flex.items-center.gap-2')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Secret Coin').closest('.flex.items-center.gap-2')?.textContent).toContain('sensitivity.badgeHigh');
  });

  it('saves a new bank account with the sensitivity chosen in the modal', async () => {
    render(<Financial />);
    fireEvent.click(screen.getByText('financial.addItem'));
    const bankButtons = screen.getAllByText('financial.categories.banks');
    fireEvent.click(bankButtons[bankButtons.length - 1]);

    const institutionInput = document.querySelectorAll('input')[0] as HTMLInputElement;
    fireEvent.change(institutionInput, { target: { value: 'New Bank' } });

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[selects.length - 1], { target: { value: 'high' } });

    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const added = updatedPlan.financial.bankAccounts.find((b: any) => b.institution === 'New Bank');
    expect(added.sensitivity).toBe('high');
  });

  // Regression: the picker's switch originally had no case for accountants,
  // residual, or crypto, so clicking those 3 categories closed the picker with no
  // modal opening — they could only ever be edited, never created.
  it.each([
    ['banks', 'addBank'], ['investments', 'addInvestment'], ['retirement', 'addRetirement'],
    ['insurance', 'addInsurance'], ['debts', 'addDebt'], ['cards', 'addCard'],
    ['safety', 'addSafety'], ['advisors', 'addAdvisor'], ['accountants', 'addAccountant'],
    ['residual', 'addResidual'], ['crypto', 'addCrypto'], ['taxes', 'addTax'],
  ])('the Add Financial Item picker opens the %s add modal', (category, modalKey) => {
    render(<Financial />);
    fireEvent.click(screen.getByText('financial.addItem'));
    const buttons = screen.getAllByText(`financial.categories.${category}`);
    fireEvent.click(buttons[buttons.length - 1]);
    expect(screen.getByText(`financial.modals.${modalKey}`)).toBeInTheDocument();
  });

  it('can edit an existing accountant entry (sensitivity round-trips)', async () => {
    render(<Financial />);
    // The accountant card's edit button.
    const card = screen.getByText('Secret Accountant').closest('.rounded-lg')!;
    const editButton = card.querySelector('button')!;
    fireEvent.click(editButton);

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[selects.length - 1], { target: { value: 'normal' } });
    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const edited = updatedPlan.financial.accountants.find((a: any) => a.id === 'a1');
    expect(edited.sensitivity).toBe('normal');
  });
});
