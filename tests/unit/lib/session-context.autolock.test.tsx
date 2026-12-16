import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SessionProvider, useSession } from '~/lib/session-context';

const mockGetVaultDir = vi.fn();
const mockSetVaultDir = vi.fn();
const mockHasExistingPlan = vi.fn();
const mockSavePlainPlan = vi.fn();
const mockLoadPlainPlan = vi.fn();
const mockIsVaultUnchangedOnDisk = vi.fn();
const mockFlushPendingVaultWrite = vi.fn();

vi.mock('~/lib/vault-storage', () => ({
  getVaultDir: (...args: unknown[]) => mockGetVaultDir(...args),
  setVaultDir: (...args: unknown[]) => mockSetVaultDir(...args),
  hasExistingPlan: (...args: unknown[]) => mockHasExistingPlan(...args),
  savePlainPlan: (...args: unknown[]) => mockSavePlainPlan(...args),
  loadPlainPlan: (...args: unknown[]) => mockLoadPlainPlan(...args),
  loadEncryptedPlan: vi.fn(),
  saveEncryptedPlan: vi.fn(),
  clearAllData: vi.fn(),
  isVaultUnchangedOnDisk: (...args: unknown[]) => mockIsVaultUnchangedOnDisk(...args),
  flushPendingVaultWrite: (...args: unknown[]) => mockFlushPendingVaultWrite(...args),
  VaultStaleError: class VaultStaleError extends Error {},
}));

// A fractional minute count keeps this test fast (~1.2s) while still exercising the
// real setInterval-driven auto-lock timer end to end, not just the data model.
const SHORT_TIMEOUT_MINUTES = 0.02; // 1200ms

// Drives the real SessionProvider through the DOM so the auto-lock timer's own
// setInterval/useEffect wiring is exercised, not just the plan.preferences data model.
function Harness() {
  const { isLocked, plan, createNewPlan, savePlan } = useSession();
  return (
    <div>
      <div data-testid="locked-state">{isLocked ? 'YES' : 'NO'}</div>
      <button onClick={() => createNewPlan('Test Plan')}>create</button>
      <button
        onClick={() => {
          if (!plan) return;
          savePlan({ ...plan, preferences: { ...plan.preferences, autoLockMinutes: SHORT_TIMEOUT_MINUTES } });
        }}
      >
        set-short-timeout
      </button>
    </div>
  );
}

describe('SessionProvider auto-lock timeout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVaultDir.mockResolvedValue('/fake/vault');
    mockSetVaultDir.mockResolvedValue(undefined);
    mockHasExistingPlan.mockResolvedValue({ exists: false, isEncrypted: false });
    mockSavePlainPlan.mockResolvedValue(undefined);
    mockLoadPlainPlan.mockResolvedValue(null);
    mockIsVaultUnchangedOnDisk.mockResolvedValue(true);
    mockFlushPendingVaultWrite.mockResolvedValue(undefined);
  });

  it('locks after the plan-configured autoLockMinutes, not a hardcoded default', async () => {
    render(
      <SessionProvider>
        <Harness />
      </SessionProvider>
    );

    await waitFor(() => expect(screen.getByText('create')).toBeInTheDocument());
    fireEvent.click(screen.getByText('create'));
    await waitFor(() => expect(screen.getByTestId('locked-state').textContent).toBe('NO'));

    // Reconfigure to a fraction-of-a-minute timeout (default is 10 minutes) so the
    // assertions below can only pass if the timer actually reads
    // plan.preferences.autoLockMinutes instead of a hardcoded constant.
    fireEvent.click(screen.getByText('set-short-timeout'));
    await waitFor(() => expect(mockSavePlainPlan).toHaveBeenCalledTimes(2));

    // Still well within the configured window.
    expect(screen.getByTestId('locked-state').textContent).toBe('NO');

    // Past the configured window: the 1s-interval poll should have locked it by now.
    await waitFor(() => expect(screen.getByTestId('locked-state').textContent).toBe('YES'), { timeout: 5000 });
  }, 10000);
});
