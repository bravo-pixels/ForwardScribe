import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Notes from '~/routes/notes';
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
    notes: [
      { id: 'n1', title: 'Normal Note', content: '', category: '', isPinned: false, color: '#ffffff', dateCreated: '2026-01-01', dateModified: '2026-01-01', sensitivity: 'normal' },
      { id: 'n2', title: 'Secret Note', content: '', category: '', isPinned: false, color: '#ffffff', dateCreated: '2026-01-01', dateModified: '2026-01-01', sensitivity: 'high' },
    ],
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Notes sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows a high-sensitivity badge only on the flagged note', () => {
    render(<Notes />);
    expect(screen.getByText('Secret Note').closest('.flex.items-center.gap-2')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Normal Note').closest('.flex.items-center.gap-2')?.textContent).not.toContain('sensitivity.badgeHigh');
  });

  it('saves a new note with the sensitivity chosen in the modal, since notes.tsx builds an explicit typed literal rather than spreading formData', async () => {
    render(<Notes />);
    fireEvent.click(screen.getByText('notes.addNote'));

    const titleInput = document.querySelectorAll('input')[1] as HTMLInputElement; // [0] is the search box
    fireEvent.change(titleInput, { target: { value: 'New Note' } });

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[selects.length - 1], { target: { value: 'high' } });

    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const added = updatedPlan.notes.find((n: any) => n.title === 'New Note');
    expect(added.sensitivity).toBe('high');
  });
});
