import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
const mockUnlock = vi.fn();
const mockCreateNewPlan = vi.fn();
const mockCreateDemoPlan = vi.fn();

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

let mockVaultReadProblem: { reason: string; message: string } | null = null;
let mockIsFirstRun: boolean | null = false;
let mockIsEncrypted = true;

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({
    isLocked: true,
    vaultDirConfigured: true,
    isFirstRun: mockIsFirstRun,
    vaultReadProblem: mockVaultReadProblem,
    isEncrypted: mockIsEncrypted,
    chooseVaultDir: mockChooseVaultDir,
    refreshFirstRunStatus: mockRefreshFirstRunStatus,
    unlock: mockUnlock,
    createNewPlan: mockCreateNewPlan,
    createDemoPlan: mockCreateDemoPlan,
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

describe('Index when the vault cannot be read', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVaultDir.mockResolvedValue('/old/vault');
    mockVaultReadProblem = { reason: 'folder-missing', message: 'gone' };
    mockIsFirstRun = null;
  });

  afterEach(() => {
    mockVaultReadProblem = null;
    mockIsFirstRun = false;
  });

  it('shows the problem, not the create or unlock form', async () => {
    renderIndex();

    expect(await screen.findByText('/old/vault')).toBeInTheDocument();
    expect(screen.getByText('vaultReadProblem.reasons.folderMissing')).toBeInTheDocument();
    expect(screen.queryByText('welcome.createTitle')).not.toBeInTheDocument();
    expect(screen.queryByText('welcome.unlockTitle')).not.toBeInTheDocument();
  });

  it('warns before switching to a folder with no binder in it', async () => {
    renderIndex();
    mockDetectProviders.mockResolvedValue([]);
    mockPickVaultDirectory.mockResolvedValue('/empty');
    mockVaultExistsAt.mockResolvedValue(false);

    fireEvent.click(screen.getByText('vaultReadProblem.chooseFolder'));
    fireEvent.click(await screen.findByText('providerSelection.somewhereElse'));
    fireEvent.click(screen.getByText('providerSelection.continueButton'));

    expect(await screen.findByText('welcome.switchVaultEmptyWarning')).toBeInTheDocument();
    expect(mockChooseVaultDir).not.toHaveBeenCalled();
  });
});

describe('13: the start screen checks new passphrases only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVaultDir.mockResolvedValue('/old/vault');
    mockGetProviderName.mockResolvedValue(null);
  });

  afterEach(() => {
    mockIsFirstRun = false;
  });

  const fillPassphrase = (value: string) => {
    for (const i of [0, 1]) {
      const input = document.querySelectorAll('input[type="password"]')[i];
      if (input) fireEvent.change(input, { target: { value } });
    }
  };

  it('refuses a short or common passphrase for a new binder', async () => {
    mockIsFirstRun = true;
    renderIndex();

    for (const [passphrase, problem] of [['kestrel-fig', 'tooShort'], ['Password1234!', 'tooCommon']]) {
      fillPassphrase(passphrase);
      fireEvent.submit(document.querySelector('form')!);
      // Once as the meter's hint, once as the error.
      expect(await screen.findAllByText(`passphrase.${problem}`)).toHaveLength(2);
    }
    expect(mockCreateNewPlan).not.toHaveBeenCalled();

    fillPassphrase('maple harbor lantern');
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(mockCreateNewPlan).toHaveBeenCalledWith(expect.anything(), 'maple harbor lantern'));
  });

  it('refuses one for demo data too', async () => {
    mockIsFirstRun = true;
    renderIndex();
    fillPassphrase('Password1234!');
    fireEvent.click(screen.getByText('welcome.loadDemoData'));
    fireEvent.click(screen.getByText('welcome.loadDemoData'));

    expect(await screen.findAllByText('passphrase.tooCommon')).toHaveLength(2);
    expect(mockCreateDemoPlan).not.toHaveBeenCalled();
  });

  // Regression: only Create Binder compared the two, so a typo in the first box encrypted the
  // demo with a passphrase nobody knew.
  it.each(['', 'maple harbor lantren'])('refuses demo data when the confirmation is "%s"', async (confirmation) => {
    mockIsFirstRun = true;
    renderIndex();
    fillPassphrase('maple harbor lantern');
    fireEvent.change(document.querySelectorAll('input[type="password"]')[1], { target: { value: confirmation } });
    fireEvent.click(screen.getByText('welcome.loadDemoData'));
    fireEvent.click(screen.getByText('welcome.loadDemoData'));
    expect(await screen.findByText('welcome.errorPassphraseMismatch')).toBeInTheDocument();
    expect(mockCreateDemoPlan).not.toHaveBeenCalled();

    fillPassphrase('maple harbor lantern');
    fireEvent.click(screen.getByText('welcome.loadDemoData'));
    await waitFor(() => expect(mockCreateDemoPlan).toHaveBeenCalledWith('maple harbor lantern'));
  });

  it('still unlocks with an old short passphrase, and says nothing about it', async () => {
    renderIndex();
    fillPassphrase('password');
    expect(screen.queryByText(/^passphrase\./)).not.toBeInTheDocument();
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(mockUnlock).toHaveBeenCalledWith('password'));
  });
});

describe('low: the start screen only says data is encrypted when it is', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVaultDir.mockResolvedValue('/old/vault');
    mockGetProviderName.mockResolvedValue(null);
  });

  afterEach(() => {
    mockIsEncrypted = true;
    mockIsFirstRun = false;
  });

  const note = () => screen.getByText(/^welcome\.localStorageNote/).textContent;

  it('follows the vault on the unlock screen', () => {
    const { unmount } = renderIndex();
    expect(note()).toBe('welcome.localStorageNote');
    unmount();
    mockIsEncrypted = false;
    renderIndex();
    expect(note()).toBe('welcome.localStorageNoteUnencrypted');
  });

  it('follows the choice made for a new binder', () => {
    mockIsFirstRun = true;
    mockIsEncrypted = false;
    renderIndex();
    expect(note()).toBe('welcome.localStorageNote');
    fireEvent.click(document.getElementById('skipEncryption')!);
    expect(note()).toBe('welcome.localStorageNoteUnencrypted');
  });
});
