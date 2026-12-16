import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PhysicalSecurity from '~/routes/physical-security';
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
    physicalSecurity: {
      safes: [{ id: 's1', location: 'Secret Safe', combinationAccessMethod: '', contents: '', notes: '', sensitivity: 'high' }],
      cabinets: [{ id: 'c1', type: 'Secret Cabinet', location: '', keyLocation: '', contents: '', notes: '', sensitivity: 'high' }],
      securitySystems: [{ id: 'sy1', systemType: 'Secret Alarm', code: '', resetInstructions: '', notes: '', sensitivity: 'high' }],
      keys: [{ id: 'k1', keyType: 'Secret Key', location: '', opensWhat: '', notes: '', sensitivity: 'high' }],
    },
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Physical Security sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows high-sensitivity badges on safes, cabinets, systems, and keys', () => {
    render(<PhysicalSecurity />);
    expect(screen.getByText('Secret Safe').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Secret Cabinet').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Secret Alarm').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Secret Key').closest('.rounded-lg')?.textContent).toContain('sensitivity.badgeHigh');
  });

  it('saves a new key against the live "keys" field (not physicalKeys) with the chosen sensitivity', async () => {
    render(<PhysicalSecurity />);
    fireEvent.click(screen.getByText('physicalSecurity.addKey'));

    const keyTypeInput = document.querySelectorAll('input')[0] as HTMLInputElement;
    fireEvent.change(keyTypeInput, { target: { value: 'New Key' } });

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[selects.length - 1], { target: { value: 'high' } });

    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.physicalSecurity.physicalKeys).toBeUndefined();
    const added = updatedPlan.physicalSecurity.keys.find((k: any) => k.keyType === 'New Key');
    expect(added.sensitivity).toBe('high');
  });
});
