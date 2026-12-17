import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SessionProvider, useSession } from '~/lib/session-context';

const mockGetVaultDir = vi.fn();
const mockSetVaultDir = vi.fn();
const mockHasExistingPlan = vi.fn();
const mockSavePlainPlan = vi.fn();

vi.mock('~/lib/vault-storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/lib/vault-storage')>()),
  getVaultDir: (...args: unknown[]) => mockGetVaultDir(...args),
  setVaultDir: (...args: unknown[]) => mockSetVaultDir(...args),
  hasExistingPlan: (...args: unknown[]) => mockHasExistingPlan(...args),
  savePlainPlan: (...args: unknown[]) => mockSavePlainPlan(...args),
  saveEncryptedPlan: vi.fn(),
  clearAllData: vi.fn(),
  createPlainVault: (...args: unknown[]) => mockSavePlainPlan(...args),
  createEncryptedVault: vi.fn(),
}));

// Drives the real SessionProvider through the DOM so createDemoPlan's actual code path
// is exercised end to end, not just ensurePlanStructure applied to demo data in
// isolation (which would pass even if createDemoPlan never called it).
function Harness() {
  const { plan, createDemoPlan } = useSession();
  return (
    <div>
      <div data-testid="contact-sensitivity">{plan?.contacts[0]?.sensitivity ?? 'none'}</div>
      <button onClick={() => createDemoPlan()}>create-demo</button>
    </div>
  );
}

describe('createDemoPlan sensitivity normalization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVaultDir.mockResolvedValue('/fake/vault');
    mockSetVaultDir.mockResolvedValue(undefined);
    mockHasExistingPlan.mockResolvedValue({ exists: false, isEncrypted: false });
    mockSavePlainPlan.mockResolvedValue(undefined);
  });

  it('normalizes demo data through ensurePlanStructure before it ever reaches state or disk, rather than leaving entries with sensitivity undefined until the next unlock', async () => {
    render(
      <SessionProvider>
        <Harness />
      </SessionProvider>
    );

    await waitFor(() => expect(screen.getByText('create-demo')).toBeInTheDocument());
    expect(screen.getByTestId('contact-sensitivity').textContent).toBe('none');

    fireEvent.click(screen.getByText('create-demo'));

    await waitFor(() => expect(screen.getByTestId('contact-sensitivity').textContent).toBe('normal'));

    // Confirm the bytes handed to the save path are already normalized too, not just
    // the in-memory state set afterward.
    expect(mockSavePlainPlan).toHaveBeenCalledTimes(1);
    const savedPlan = mockSavePlainPlan.mock.calls[0][0];
    expect(savedPlan.contacts[0]?.sensitivity).toBe('normal');
  });
});
