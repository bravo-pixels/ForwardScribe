import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AppLayout } from '~/components/AppLayout';

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

vi.mock('~/lib/toast-context', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({
    isLocked: false,
    lock: vi.fn(),
    timeUntilAutoLock: 15 * 60 * 1000,
    plan: { title: 'My ForwardScribe' },
    isEncrypted: true,
    addEncryption: vi.fn(),
    resetPlan: vi.fn(),
  }),
}));

// These need the vault, Tauri or ThemeProvider; irrelevant to the nav rendering under test.
vi.mock('~/components/StaleWriteModal', () => ({ StaleWriteModal: () => null }));
vi.mock('~/components/VaultSyncWatcher', () => ({ VaultSyncWatcher: () => null }));
vi.mock('~/components/ThemeToggle', () => ({ ThemeToggle: () => null }));

describe('AppLayout', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the desktop and mobile nav lists without missing-key warnings', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout>
          <div>content</div>
        </AppLayout>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByLabelText('Open menu'));

    // One desktop and one mobile link per section, plus the separator after Notes in each.
    expect(screen.getAllByText('navigation.settings')).toHaveLength(2);
    const keyWarnings = consoleError.mock.calls.filter((args) =>
      args.some((arg) => typeof arg === 'string' && arg.includes('unique "key"'))
    );
    expect(keyWarnings).toEqual([]);
  });
});
