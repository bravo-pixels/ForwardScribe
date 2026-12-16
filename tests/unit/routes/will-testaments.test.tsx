import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import WillTestaments from '~/routes/will-testaments';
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

function makePlan(sectionSensitivity: 'normal' | 'high' = 'normal'): Plan {
  return {
    contacts: [],
    willTestaments: {
      sensitivity: sectionSensitivity,
      willLocation: '', trustLocation: '', executor: '', executorContact: '',
      attorney: '', attorneyContact: '', accountant: '', accountantContact: '',
      funeralPreferences: '', specialInstructions: '', generalNotes: '',
      funeralPreferencesSensitivity: 'normal', specialInstructionsSensitivity: 'normal', generalNotesSensitivity: 'normal',
      estateContacts: [
        { id: 'ec1', type: 'new', name: 'Normal Norm', relationship: '', phone: '', email: '', address: '', notes: '', sensitivity: 'normal' },
        { id: 'ec2', type: 'new', name: 'Secret Sue', relationship: '', phone: '', email: '', address: '', notes: '', sensitivity: 'high' },
      ],
      assets: [
        { id: 'a1', name: 'House', type: '', inputMode: 'simple', simpleDistribution: '', beneficiaries: [], location: '', estimatedValue: '', notes: '', sensitivity: 'high' },
      ],
    },
  } as unknown as Plan;
}

let currentPlan: Plan;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ plan: currentPlan }),
}));

describe('Will & Testaments sensitivity controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
  });

  it('shows a high-sensitivity badge only on flagged estate contacts and assets', () => {
    render(<WillTestaments />);
    expect(screen.getByText('Secret Sue').closest('div')?.textContent).toContain('sensitivity.badgeHigh');
    expect(screen.getByText('Normal Norm').closest('div')?.textContent).not.toContain('sensitivity.badgeHigh');
    expect(screen.getByText('House').closest('div')?.textContent).toContain('sensitivity.badgeHigh');
  });

  it('seeds a new estate contact\'s sensitivity from the section-level default', () => {
    currentPlan = makePlan('high');
    render(<WillTestaments />);
    fireEvent.click(screen.getAllByText('willTestaments.addContact')[0]);

    // Last select in the open modal is the entry's SensitivitySelect.
    const selects = screen.getAllByRole('combobox');
    expect((selects[selects.length - 1] as HTMLSelectElement).value).toBe('high');
  });

  it('seeds a new asset\'s sensitivity from the section-level default', () => {
    currentPlan = makePlan('high');
    render(<WillTestaments />);
    fireEvent.click(screen.getAllByText('willTestaments.addAsset')[0]);

    const selects = screen.getAllByRole('combobox');
    expect((selects[selects.length - 1] as HTMLSelectElement).value).toBe('high');
  });

  it('does not seed high sensitivity onto a new estate contact when the section is normal', () => {
    render(<WillTestaments />);
    fireEvent.click(screen.getAllByText('willTestaments.addContact')[0]);

    const selects = screen.getAllByRole('combobox');
    expect((selects[selects.length - 1] as HTMLSelectElement).value).toBe('normal');
  });

  // Regression: handleSaveContact/handleSaveAsset build their saved entry as an
  // explicit typed literal and originally omitted `sensitivity`, so a High marking
  // chosen in the modal was silently dropped on save (and backfilled to 'normal'
  // on the next load) — which would leak these entries into the PDF export.
  it('persists the chosen sensitivity when saving an estate contact', async () => {
    currentPlan = makePlan('high');
    render(<WillTestaments />);
    fireEvent.click(screen.getAllByText('willTestaments.addContact')[0]);
    const nameInput = screen.getByText('willTestaments.name').parentElement!.querySelector('input')!;
    fireEvent.change(nameInput, { target: { value: 'New Person' } });
    const saveButtons = screen.getAllByText('common.save');
    fireEvent.click(saveButtons[saveButtons.length - 1]);

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const saved = updatedPlan.willTestaments.estateContacts.find((c: any) => c.name === 'New Person');
    expect(saved.sensitivity).toBe('high');
  });

  it('persists the chosen sensitivity when saving an asset', async () => {
    currentPlan = makePlan('high');
    render(<WillTestaments />);
    fireEvent.click(screen.getAllByText('willTestaments.addAsset')[0]);
    const nameInput = screen.getByText('willTestaments.assetName').parentElement!.querySelector('input')!;
    fireEvent.change(nameInput, { target: { value: 'New Asset' } });
    const saveButtons = screen.getAllByText('common.save');
    fireEvent.click(saveButtons[saveButtons.length - 1]);

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    const saved = updatedPlan.willTestaments.assets.find((a: any) => a.name === 'New Asset');
    expect(saved.sensitivity).toBe('high');
  });

  it('includes the toggled sensitivity in the Additional Instructions save payload', async () => {
    render(<WillTestaments />);
    fireEvent.click(document.getElementById('funeralPreferencesSensitivity')!);
    const saveButtons = screen.getAllByText('common.save');
    fireEvent.click(saveButtons[saveButtons.length - 1]);

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.willTestaments.funeralPreferencesSensitivity).toBe('high');
  });
});
