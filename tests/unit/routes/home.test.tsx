import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Home from '~/routes/home';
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
    home: [
      { id: 'h1', title: 'Normal Item', notes: '', dateCreated: '2026-01-01', dateModified: '2026-01-01', sensitivity: 'normal' },
      { id: 'h2', title: 'Secret Item', notes: '', dateCreated: '2026-01-01', dateModified: '2026-01-01', sensitivity: 'high' },
    ],
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Home sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows a high-sensitivity badge only on the flagged item', () => {
    render(<Home />);
    expect(screen.getByText('Secret Item').closest('.flex.items-center.gap-2')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Normal Item').closest('.flex.items-center.gap-2')?.textContent).not.toContain('sensitivity.badgeHigh');
  });

  it('saves a new item with the sensitivity chosen in the modal, since home.tsx builds an explicit typed literal rather than spreading formData', async () => {
    render(<Home />);
    fireEvent.click(screen.getByText('home.addItem'));

    const titleInput = document.querySelector('input') as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: 'New Item' } });

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[selects.length - 1], { target: { value: 'high' } });

    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const added = updatedPlan.home.find((i: any) => i.title === 'New Item');
    expect(added.sensitivity).toBe('high');
  });
});
