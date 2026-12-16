import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Dashboard from '~/routes/dashboard';
import type { Plan } from '~/types';

vi.mock('~/components/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({
    t: (key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${JSON.stringify(vars)})` : key),
  }),
}));

let currentPlan: Plan;

vi.mock('~/lib/session-context', async () => {
  const actual = await vi.importActual<typeof import('~/lib/session-context')>('~/lib/session-context');
  return { ...actual, useSession: () => ({ plan: currentPlan }) };
});

function physicalSecurityRow() {
  return screen.getByText('dashboard.sections.physicalSecurity').parentElement!;
}

describe('Dashboard completeness: Physical Security', () => {
  // Regression: the completeness counter read the dead `physicalKeys` field (and a
  // nonexistent `securityCabinets` field) instead of the live `keys`/`cabinets`.
  it('counts keys and cabinets saved by the live UI', async () => {
    const { createEmptyPlan } = await import('~/lib/session-context');
    currentPlan = createEmptyPlan('Test', false);
    currentPlan.physicalSecurity.keys = [
      { id: 'k1', keyType: 'House', location: 'Drawer', opensWhat: 'Front door', notes: '', sensitivity: 'normal' },
    ];
    currentPlan.physicalSecurity.cabinets = [
      { id: 'c1', type: 'Filing', location: 'Office', keyLocation: '', contents: '', notes: '', sensitivity: 'normal' },
    ];
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(physicalSecurityRow().textContent).toContain('2 dashboard.items');
    expect(physicalSecurityRow().parentElement!.textContent).toContain('✓');
  });
});

describe('Dashboard high-sensitivity warning', () => {
  // Regression: the warning used to count high-sensitivity Documents only, so
  // high content in any of the other sections was invisible in the count.
  it('counts high-sensitivity content across every section, not just Documents', async () => {
    const { createEmptyPlan } = await import('~/lib/session-context');
    currentPlan = createEmptyPlan('Test', false);
    currentPlan.documents = [
      { id: 'd1', title: 'Doc', locationType: 'physical', location: '', details: '', notes: '', sensitivity: 'high' },
    ];
    currentPlan.financial.bankAccounts = [
      { id: 'b1', institution: 'Bank', accountType: '', accountNumber: '', routingNumber: '', contactInfo: '', notes: '', sensitivity: 'high' },
    ];
    currentPlan.contacts = [
      { id: 'c1', name: 'Pat', relationship: '', phone: '', email: '', notes: '', notifyBeforeSocial: false, order: 0, sensitivity: 'high' },
    ];
    currentPlan.securityRecovery.backupCodes = 'codes';
    currentPlan.securityRecovery.backupCodesSensitivity = 'high';
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.getByText('dashboard.warnings.highSensitivityItems({"count":4})')).toBeInTheDocument();
  });

  it('counts high-sensitivity content even when no Documents are marked high', async () => {
    const { createEmptyPlan } = await import('~/lib/session-context');
    currentPlan = createEmptyPlan('Test', false);
    currentPlan.notes = [
      { id: 'n1', title: 'Note', content: '', category: '', dateCreated: '', dateModified: '', isPinned: false, color: '', sensitivity: 'high' },
    ];
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.getByText('dashboard.warnings.highSensitivityItem')).toBeInTheDocument();
  });

  it('shows no high-sensitivity warning when nothing is marked high', async () => {
    const { createEmptyPlan } = await import('~/lib/session-context');
    currentPlan = createEmptyPlan('Test', false);
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.queryByText(/dashboard\.warnings\.highSensitivity/)).not.toBeInTheDocument();
  });
});
