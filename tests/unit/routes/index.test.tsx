import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Index from '~/routes/index';

const mockChooseVaultDir = vi.fn();
const mockRefreshFirstRunStatus = vi.fn();
const mockPickVaultDirectory = vi.fn();
const mockCreateProviderSubdir = vi.fn();
const mockGetProviderName = vi.fn();
const mockSetProviderName = vi.fn();
const mockGetVaultDir = vi.fn();
const mockVaultExistsAt = vi.fn();
const mockDetectProviders = vi.fn();
const mockGetProviderTipShown = vi.fn();

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({
    isLocked: true,
    vaultDirConfigured: true,
    isFirstRun: false,
    isEncrypted: true,
    chooseVaultDir: mockChooseVaultDir,
    refreshFirstRunStatus: mockRefreshFirstRunStatus,
    unlock: vi.fn(),
    createNewPlan: vi.fn(),
    createDemoPlan: vi.fn(),
    error: null,
    clearError: vi.fn(),
  }),
}));

vi.mock('~/lib/vault-storage', () => ({
  pickVaultDirectory: (...args: unknown[]) => mockPickVaultDirectory(...args),
  createProviderSubdir: (...args: unknown[]) => mockCreateProviderSubdir(...args),
  getProviderName: (...args: unknown[]) => mockGetProviderName(...args),
  setProviderName: (...args: unknown[]) => mockSetProviderName(...args),
  getProviderTipShown: (...args: unknown[]) => mockGetProviderTipShown(...args),
  setProviderTipShown: vi.fn(),
  getVaultDir: (...args: unknown[]) => mockGetVaultDir(...args),
  vaultExistsAt: (...args: unknown[]) => mockVaultExistsAt(...args),
  detectProviders: (...args: unknown[]) => mockDetectProviders(...args),
}));

function renderIndex() {
  return render(
    <MemoryRouter>
      <Index />
    </MemoryRouter>
  );
}

// Drives the "switch vault" modal from the link through to the confirm step, choosing
// the custom-folder ("Somewhere else") option, without submitting the confirm step.
async function openSwitchVaultConfirm(vaultPath: string) {
  mockDetectProviders.mockResolvedValue([]);
  mockPickVaultDirectory.mockResolvedValue(vaultPath);
  mockVaultExistsAt.mockResolvedValue(false);

  fireEvent.click(screen.getByText('welcome.switchVaultLink'));
  await waitFor(() => expect(screen.getByText('providerSelection.somewhereElse')).toBeInTheDocument());

  fireEvent.click(screen.getByText('providerSelection.somewhereElse'));
  fireEvent.click(screen.getByText('providerSelection.continueButton'));

  await waitFor(() => expect(screen.getByText('welcome.switchVaultConfirm')).toBeInTheDocument());
}

describe('Index vault switching', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVaultDir.mockResolvedValue('/old/vault');
    mockGetProviderName.mockResolvedValue('Syncthing');
    mockChooseVaultDir.mockResolvedValue(undefined);
    mockSetProviderName.mockResolvedValue(undefined);
    mockRefreshFirstRunStatus.mockResolvedValue(undefined);
  });

  it('shows the safety-net banner on the unlock screen (not just the create-vault screen) after switching', async () => {
    renderIndex();

    await openSwitchVaultConfirm('/new/vault');
    fireEvent.click(screen.getByText('welcome.switchVaultConfirm'));

    await waitFor(() => expect(mockChooseVaultDir).toHaveBeenCalledWith('/new/vault'));

    // isFirstRun is false in this suite, so the unlock form renders, not the create
    // form. Regression: the banner used to be nested inside the create-form branch only.
    expect(screen.getByText('welcome.unlockTitle')).toBeInTheDocument();
    expect(screen.getByText('welcome.wrongVaultNotice')).toBeInTheDocument();
  });

  it('restores both the vault directory and the provider name when switching back', async () => {
    renderIndex();

    await openSwitchVaultConfirm('/new/vault');
    fireEvent.click(screen.getByText('welcome.switchVaultConfirm'));
    await waitFor(() => expect(screen.getByText('welcome.wrongVaultNotice')).toBeInTheDocument());

    mockChooseVaultDir.mockClear();
    mockSetProviderName.mockClear();

    fireEvent.click(screen.getByText('welcome.switchBackLink'));

    await waitFor(() => expect(mockChooseVaultDir).toHaveBeenCalledWith('/old/vault'));
    // Regression: switching back used to restore the vault dir but leave the provider
    // name pointed at whatever was switched to (e.g. still "Syncthing" -> wrong label
    // if the user had switched to a provider-detected folder instead of custom).
    expect(mockSetProviderName).toHaveBeenCalledWith('Syncthing');
    await waitFor(() => expect(screen.queryByText('welcome.wrongVaultNotice')).not.toBeInTheDocument());
  });

  it('does not let Cancel/Escape close the confirm modal while a switch is still in flight', async () => {
    renderIndex();
    await openSwitchVaultConfirm('/new/vault');

    let resolveChooseVaultDir: () => void = () => {};
    mockChooseVaultDir.mockReturnValue(new Promise<void>((resolve) => { resolveChooseVaultDir = resolve; }));

    fireEvent.click(screen.getByText('welcome.switchVaultConfirm'));
    await waitFor(() => expect(screen.getByText('welcome.switchVaultSwitching')).toBeInTheDocument());

    // Regression: Cancel used to stay enabled and close the modal immediately, giving
    // the impression the switch was aborted while chooseVaultDir/setProviderName/
    // refreshFirstRunStatus kept running in the background and landed anyway.
    expect(screen.getByText('common.cancel')).toBeDisabled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByText('welcome.switchVaultTitle')).toBeInTheDocument();

    resolveChooseVaultDir();
    await waitFor(() => expect(screen.queryByText('welcome.switchVaultTitle')).not.toBeInTheDocument());
  });
});
