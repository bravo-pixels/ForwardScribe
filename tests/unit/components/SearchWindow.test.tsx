import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { AppLayout } from '~/components/AppLayout';
import { Modal } from '~/components/Modal';
import { SearchProvider } from '~/lib/search-context';
import type { Plan } from '~/types';

vi.mock('~/lib/language-context', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('~/lib/toast-context', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('~/components/StaleWriteModal', () => ({ StaleWriteModal: () => null }));
vi.mock('~/components/VaultSyncWatcher', () => ({ VaultSyncWatcher: () => null }));
vi.mock('~/components/ThemeToggle', () => ({ ThemeToggle: () => null }));

const note = (id: string, title: string, content: string, sensitivity = 'normal') => ({ id, title, content, category: '', sensitivity });
const plan = {
  title: 'Binder',
  notes: [note('n1', 'Boat', 'at the marina'), note('n2', 'Letter', 'marina secret', 'high'), ...[3, 4, 5, 6, 7, 8].map((n) => note(`n${n}`, `Dock ${n}`, ''))],
} as unknown as Plan;
let isLocked = false;
vi.mock('~/lib/session-context', () => ({
  useSession: () => ({ isLocked, plan, lock: vi.fn(), timeUntilAutoLock: 900000, isEncrypted: true, addEncryption: vi.fn(), resetPlan: vi.fn() }),
}));

function Page({ hasForm }: { hasForm?: boolean }) {
  const { pathname, search, hash } = useLocation();
  return (
    <AppLayout>
      <div data-testid="address">{pathname + search + hash}</div>
      {pathname === '/notes' && plan.notes.map((n) => <div key={n.id} data-entry-id={n.id} data-testid={n.id} />)}
      {hasForm && <Modal isOpen onClose={() => {}} title="A form">form</Modal>}
    </AppLayout>
  );
}

const app = (hasForm = false) => (
  <MemoryRouter initialEntries={['/contacts']}>
    <SearchProvider><Page hasForm={hasForm} /></SearchProvider>
  </MemoryRouter>
);
const box = () => screen.queryByLabelText<HTMLInputElement>('search.placeholder');
const openWith = (key: string, modifier = 'ctrlKey') => fireEvent.keyDown(window, { key, [modifier]: true });
const type = (value: string) => fireEvent.change(box()!, { target: { value } });
const result = (name: RegExp) => screen.getByRole('button', { name });

describe('search window', () => {
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    isLocked = false;
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  it('opens from the header button and with F or K, and closes with Escape', () => {
    render(app());
    fireEvent.click(screen.getByLabelText('search.title'));
    expect(box()).toBe(document.activeElement);
    for (const key of ['f', 'k']) {
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(box()).toBeNull();
      openWith(key);
      expect(box()).not.toBeNull();
    }
  });

  it("doesn't open over a form, where changing page would lose what was typed", () => {
    render(app(true));
    openWith('f');
    expect(box()).toBeNull();
  });

  it('opens a result on its page, scrolls to it, highlights it and keeps the search out of the address', async () => {
    render(app());
    openWith('f');
    type('boat');
    fireEvent.click(result(/^Boat/));

    expect(box()).toBeNull();
    expect(screen.getByTestId('address').textContent).toBe('/notes');
    const entry = screen.getByTestId('n1');
    await waitFor(() => expect(entry.hasAttribute('data-search-highlight')).toBe(true));
    expect(scrollIntoView.mock.contexts).toEqual([entry]);
    expect(document.activeElement).toBe(entry);
  });

  it('moves with the arrow keys and opens the first result with Return', async () => {
    render(app());
    openWith('k');
    type('dock');
    fireEvent.keyDown(box()!, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Dock 3');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Dock 4');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(box());
    fireEvent.keyDown(box()!, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('n3').hasAttribute('data-search-highlight')).toBe(true));
  });

  it('goes back to the top of the list for a new search', () => {
    render(app());
    openWith('f');
    type('dock');
    const list = box()!.closest('.overflow-y-auto')!;
    list.scrollTop = 300;
    type('boat');
    expect(list.scrollTop).toBe(0);
  });

  it('hides the text of a High Sensitivity match', () => {
    render(app());
    openWith('f');
    type('marina');
    expect(result(/^Boat/).textContent).toContain('at the marina');
    const hidden = result(/^Letter/).textContent;
    expect(hidden).toContain('search.hiddenText');
    expect(hidden).toContain('sensitivity.badgeHigh');
    expect(hidden).not.toContain('secret');
  });

  it('brings back the last search until the binder locks', () => {
    const { rerender } = render(app());
    openWith('f');
    type('boat');
    fireEvent.keyDown(window, { key: 'Escape' });
    openWith('f');
    expect(box()!.value).toBe('boat');
    fireEvent.keyDown(window, { key: 'Escape' });

    act(() => { isLocked = true; });
    rerender(app());
    isLocked = false;
    rerender(app());
    openWith('f');
    expect(box()!.value).toBe('');
  });
});
