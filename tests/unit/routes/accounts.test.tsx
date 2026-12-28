import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Accounts from '~/routes/accounts';
import type { Plan } from '~/types';
import en from '~/lib/i18n/locales/en.json';
import accountsSource from '~/routes/accounts?raw';
import cardSource from '~/components/ServiceAccountsCard?raw';

const mockConfirm = vi.hoisted(() => vi.fn());
vi.mock('~/lib/confirm-action', () => ({ confirmAction: mockConfirm }));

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
      phoneInternet: [],
      householdServices: [],
      memberships: [],
      onlineAccounts: [],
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
    fireEvent.click(screen.getByLabelText('accounts.addSubscription'));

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

const GROUPS = [
  { key: 'phoneInternet', add: 'accounts.addPhoneInternet', entry: {
    provider: 'P-provider', type: 'P-type', phoneNumber: 'P-number', accountNumber: 'P-account', contactInfo: 'P-contact',
    beforeCancelling: 'P-before', monthlyFee: 'P-fee', paymentMethod: 'P-pay', notes: 'P-notes' } },
  { key: 'householdServices', add: 'accounts.addHouseholdService', entry: {
    provider: 'H-provider', type: 'H-type', accountNumber: 'H-account', contactInfo: 'H-contact', serviceAddress: 'H-address',
    monthlyFee: 'H-fee', paymentMethod: 'H-pay', notes: 'H-notes' } },
  { key: 'memberships', add: 'accounts.addMembership', entry: {
    name: 'M-name', type: 'M-type', memberNumber: 'M-number', pointsBalance: 'M-points', expirationDate: '2027-03-04',
    contactInfo: 'M-contact', fee: 'M-fee', paymentMethod: 'M-pay', notes: 'M-notes' } },
  { key: 'onlineAccounts', add: 'accounts.addOnlineAccount', entry: {
    name: 'O-name', type: 'O-type', website: 'O-site', username: 'O-user', notes: 'O-notes' } },
] as const;

// Labels that differ from the field's own name.
const LABELS: Record<string, string> = {
  'householdServices.monthlyFee': 'accounts.fields.typicalMonthlyCost',
  'memberships.expirationDate': 'accounts.fields.expiresOrRenews',
  'onlineAccounts.username': 'accounts.fields.accountUsername',
};
const labelFor = (group: string, field: string) =>
  field === 'notes' ? 'contacts.notes' : LABELS[`${group}.${field}`] ?? `accounts.fields.${field}`;

describe.each(GROUPS)('Accounts group $key', ({ key, add, entry }) => {
  const name = Object.values(entry)[0];
  const existing = { ...entry, id: 'x1', status: 'transfer', sensitivity: 'high' };
  const setItems = (items: unknown[]) => { (currentPlan.accounts[key] as unknown[]) = items; };

  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('saves every field from the form, with the chosen status and sensitivity', async () => {
    render(<Accounts />);
    fireEvent.click(screen.getByLabelText(add));
    expect(screen.getByText('common.save')).toBeDisabled();
    for (const [field, value] of Object.entries(entry)) {
      fireEvent.change(screen.getByLabelText(labelFor(key, field)), { target: { value } });
    }
    const [status, sensitivity] = screen.getAllByRole('combobox');
    fireEvent.change(status, { target: { value: 'transfer' } });
    fireEvent.change(sensitivity, { target: { value: 'high' } });
    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [saved] = mockUpdatePlan.mock.calls[0];
    expect(saved.accounts[key]).toEqual([expect.objectContaining({ ...entry, status: 'transfer', sensitivity: 'high' })]);
    expect(saved.accounts[key][0].id).toBeTruthy();
    expect(saved.accounts.subscriptions).toBe(currentPlan.accounts.subscriptions);
  });

  it('shows every field, the status and the sensitivity badge without opening the entry', () => {
    setItems([existing]);
    render(<Accounts />);
    const row = screen.getByLabelText(`common.edit ${name}`).closest('.rounded-lg')!;
    for (const value of Object.values(entry)) expect(row.textContent).toContain(value);
    expect(row.textContent).toContain('accounts.fields.statusTransfer');
    expect(row.textContent).toContain('sensitivity.badgeHigh');
  });

  it('edits an entry in place', async () => {
    setItems([existing, { ...existing, id: 'x2' }]);
    render(<Accounts />);
    fireEvent.click(screen.getAllByLabelText(`common.edit ${name}`)[0]);
    fireEvent.change(screen.getByLabelText('contacts.notes'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByText('common.save'));
    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    expect(mockUpdatePlan.mock.calls[0][0].accounts[key]).toEqual([{ ...existing, notes: 'Changed' }, { ...existing, id: 'x2' }]);
  });

  it('deletes an entry only after confirmation', async () => {
    setItems([existing]);
    render(<Accounts />);
    mockConfirm.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByLabelText(`common.delete ${name}`));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockUpdatePlan).not.toHaveBeenCalled();

    mockConfirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByLabelText(`common.delete ${name}`));
    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    expect(mockUpdatePlan.mock.calls[0][0].accounts[key]).toEqual([]);
  });
});

describe('Accounts details that used to be hidden or missing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows billing details and export instructions on the page', () => {
    Object.assign(currentPlan.accounts.subscriptions[0], {
      monthlyFee: '$19.99', paymentMethod: 'Card 1234', autoPayEnabled: true, contractEndDate: '2027-01-31', cancellationNoticeDays: 45,
    });
    Object.assign(currentPlan.accounts.cloudServices[0], { autoPayEnabled: true });
    Object.assign(currentPlan.accounts.socialMedia[0], { exportInstructions: 'Use the download tool' });
    render(<Accounts />);
    const row = (text: string) => screen.getByText(text).closest('.rounded-lg')!.textContent;
    for (const value of ['$19.99', 'Card 1234', 'accounts.fields.autoPayEnabled', '2027-01-31', '45']) {
      expect(row('Normal Sub')).toContain(value);
    }
    expect(row('Secret Cloud')).toContain('accounts.fields.autoPayEnabled');
    expect(row('SecretGram')).toContain('Use the download tool');
  });

  it('saves the monthly fee entered for a subscription', async () => {
    render(<Accounts />);
    fireEvent.click(screen.getByLabelText('accounts.addSubscription'));
    fireEvent.change(document.querySelectorAll('input')[0], { target: { value: 'New Sub' } });
    fireEvent.change(screen.getByPlaceholderText('accounts.fields.monthlyFeePlaceholder'), { target: { value: '$5' } });
    fireEvent.click(screen.getByText('common.save'));
    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    expect(mockUpdatePlan.mock.calls[0][0].accounts.subscriptions[2].monthlyFee).toBe('$5');
  });
});

describe('Accounts text', () => {
  it('has English text for every key the page uses', () => {
    const source = [accountsSource, cardSource].join('\n');
    const keys = [...source.matchAll(/'(accounts\.[\w.]+)'/g)].map(m => m[1]);
    expect(keys.length).toBeGreaterThan(80);
    const missing = keys.filter(key => typeof key.split('.').reduce((node: any, part) => node?.[part], en) !== 'string');
    expect(missing).toEqual([]);
  });
});
