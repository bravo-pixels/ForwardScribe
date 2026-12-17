import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Settings from '~/routes/settings';
import type { Plan } from '~/types';

const mockUpdatePlan = vi.fn();
const mockGetVaultDir = vi.fn();
const mockGetProviderName = vi.fn();

vi.mock('~/components/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

const mockConfirmAction = vi.fn();
vi.mock('~/lib/confirm-action', () => ({
  confirmAction: (...args: unknown[]) => mockConfirmAction(...args),
}));

vi.mock('~/lib/toast-context', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

const mockOpenReleasesPage = vi.fn();
vi.mock('~/lib/releases', () => ({
  APP_VERSION: '9.9.9',
  RELEASES_ADDRESS: 'github.com/bravo-pixels/ForwardScribe/releases',
  SOURCE_ADDRESS: 'github.com/bravo-pixels/ForwardScribe',
  openReleasesPage: () => mockOpenReleasesPage(),
}));

vi.mock('~/hooks/usePlanUpdater', () => ({
  usePlanUpdater: () => ({ updatePlan: mockUpdatePlan }),
}));

vi.mock('~/lib/vault-storage', () => ({
  getVaultDir: (...args: unknown[]) => mockGetVaultDir(...args),
  setVaultDir: vi.fn(),
  pickVaultDirectory: vi.fn(),
  getProviderName: (...args: unknown[]) => mockGetProviderName(...args),
  setProviderName: vi.fn(),
  createProviderSubdir: vi.fn(),
  detectProviders: vi.fn().mockResolvedValue([]),
}));

function makePlan(auditLogs: Plan['auditLogs'] = []): Plan {
  return {
    title: 'Test Binder',
    preferences: {
      showEncryptionWarning: true,
      autoLockMinutes: 10,
    },
    auditLogs,
  } as Plan;
}

let currentPlan: Plan;
let currentIsEncrypted = false;
let currentVaultIterations: number | null = null;
const mockUpgradeVaultSecurity = vi.fn();
const mockAddEncryption = vi.fn();
const mockChangePassphrase = vi.fn();

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({
    plan: currentPlan,
    isEncrypted: currentIsEncrypted,
    addEncryption: mockAddEncryption,
    changePassphrase: mockChangePassphrase,
    vaultIterations: currentVaultIterations,
    upgradeVaultSecurity: mockUpgradeVaultSecurity,
    resetPlan: vi.fn(),
  }),
}));

describe('Settings auto-lock timeout control', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
    mockGetVaultDir.mockResolvedValue('/fake/vault');
    mockGetProviderName.mockResolvedValue(null);
  });

  it('highlights the plan-configured timeout and saves a new one when clicked', async () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('settings.autoLockTimeout')).toBeInTheDocument());

    const tenMinButton = screen.getByText('settings.autoLockOptions.10');
    expect(tenMinButton.className).toContain('border-blue-500');

    const thirtyMinButton = screen.getByText('settings.autoLockOptions.30');
    expect(thirtyMinButton.className).not.toContain('border-blue-500');

    fireEvent.click(thirtyMinButton);

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [savedPlan] = mockUpdatePlan.mock.calls[0];
    expect(savedPlan.preferences.autoLockMinutes).toBe(30);
  });
});

describe('Settings binder name control', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
    mockGetVaultDir.mockResolvedValue('/fake/vault');
    mockGetProviderName.mockResolvedValue(null);
  });

  it('pre-fills the current binder name and disables Save until it changes', async () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    const input = await screen.findByDisplayValue('Test Binder');
    expect(screen.getByText('common.save')).toBeDisabled();

    fireEvent.change(input, { target: { value: 'Test Binder' } });
    expect(screen.getByText('common.save')).toBeDisabled();
  });

  it('saves a new binder name when changed and Save is clicked', async () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    const input = await screen.findByDisplayValue('Test Binder');
    fireEvent.change(input, { target: { value: "John's Life Binder" } });
    expect(screen.getByText('common.save')).not.toBeDisabled();

    fireEvent.click(screen.getByText('common.save'));

    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan, successMessage] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.title).toBe("John's Life Binder");
    expect(successMessage).toBe('settings.binderNameUpdated');
  });

  it('does not save a blank or whitespace-only name', async () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    const input = await screen.findByDisplayValue('Test Binder');
    fireEvent.change(input, { target: { value: '   ' } });
    expect(screen.getByText('common.save')).toBeDisabled();
  });
});

describe('Settings audit log clearing control', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVaultDir.mockResolvedValue('/fake/vault');
    mockGetProviderName.mockResolvedValue(null);
  });

  it('disables the clear button when there are no audit log entries', async () => {
    currentPlan = makePlan([]);
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('auditLog.clearAll')).toBeInTheDocument());
    expect(screen.getByText('auditLog.clearAll')).toBeDisabled();
  });

  it('clears all audit log entries when confirmed', async () => {
    currentPlan = makePlan([
      { id: '1', action: 'user_update', details: 'Updated contacts', timestamp: '2026-03-09T10:00:00.000Z' },
    ]);
    mockConfirmAction.mockResolvedValue(true);

    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('auditLog.clearAll')).not.toBeDisabled());
    fireEvent.click(screen.getByText('auditLog.clearAll'));

    expect(mockConfirmAction).toHaveBeenCalledWith('auditLog.clearConfirm');
    await waitFor(() => expect(mockUpdatePlan).toHaveBeenCalledTimes(1));
    const [updatedPlan, successMessage, auditAction, auditDetails] = mockUpdatePlan.mock.calls[0];
    expect(updatedPlan.auditLogs).toEqual([]);
    expect(successMessage).toBe('auditLog.clearedSuccess');
    expect(auditAction).toBe('audit_log_cleared');
    expect(auditDetails).toBe('auditLog.clearedDetails');
  });
});

describe('Settings about section', () => {
  beforeEach(() => {
    currentPlan = makePlan();
  });

  it('shows the source code address as text, and links out to nothing', () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    expect(screen.getByText('github.com/bravo-pixels/ForwardScribe')).toBeInTheDocument();
    const externalLinks = Array.from(document.querySelectorAll('a')).filter(a => /^https?:/.test(a.getAttribute('href') ?? ''));
    expect(externalLinks).toEqual([]);
  });

  it('shows the installed version and where to find updates', () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    expect(screen.getByText('settings.appVersion')).toBeInTheDocument();
    expect(screen.getByText('github.com/bravo-pixels/ForwardScribe/releases')).toBeInTheDocument();
    expect(mockOpenReleasesPage).not.toHaveBeenCalled();
  });

  it('opens the releases page only when Check for Updates is clicked', async () => {
    mockOpenReleasesPage.mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText('settings.checkForUpdates'));
    await waitFor(() => expect(mockOpenReleasesPage).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('settings.checkForUpdatesError')).not.toBeInTheDocument();
  });

  it('points to the address when the browser cannot be opened', async () => {
    mockOpenReleasesPage.mockRejectedValue("Couldn't open the releases page");
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText('settings.checkForUpdates'));
    expect(await screen.findByText('settings.checkForUpdatesError')).toBeInTheDocument();
  });

  it('has no sponsorship or donation prompt', () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

    expect(screen.queryByText('settings.sponsorOnGitHub')).not.toBeInTheDocument();
  });
});

describe('Settings vault security upgrade', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
    currentIsEncrypted = true;
    mockGetVaultDir.mockResolvedValue('/fake/vault');
    mockGetProviderName.mockResolvedValue(null);
    mockUpgradeVaultSecurity.mockResolvedValue(undefined);
  });

  afterEach(() => {
    currentIsEncrypted = false;
    currentVaultIterations = null;
  });

  const renderSettings = () =>
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    );

  it('offers the upgrade for a vault at 100,000 rounds, with the warning about older versions', () => {
    currentVaultIterations = 100000;
    renderSettings();
    expect(screen.getByText('settings.upgradeSecurityButton')).toBeInTheDocument();
    expect(screen.getByText('settings.upgradeSecurityWarning')).toBeInTheDocument();
  });

  it('upgrades only after the user confirms', async () => {
    currentVaultIterations = 100000;
    mockConfirmAction.mockResolvedValue(true);
    renderSettings();

    fireEvent.click(screen.getByText('settings.upgradeSecurityButton'));

    await waitFor(() => expect(mockUpgradeVaultSecurity).toHaveBeenCalledTimes(1));
    expect(mockConfirmAction).toHaveBeenCalledWith('settings.upgradeSecurityConfirm');
  });

  it('changes nothing when the confirmation is declined', async () => {
    currentVaultIterations = 100000;
    mockConfirmAction.mockResolvedValue(false);
    renderSettings();

    fireEvent.click(screen.getByText('settings.upgradeSecurityButton'));

    await waitFor(() => expect(mockConfirmAction).toHaveBeenCalledTimes(1));
    expect(mockUpgradeVaultSecurity).not.toHaveBeenCalled();
  });

  it('shows the error when the upgrade fails', async () => {
    currentVaultIterations = 100000;
    mockConfirmAction.mockResolvedValue(true);
    mockUpgradeVaultSecurity.mockRejectedValue(new Error('archive failed'));
    renderSettings();

    fireEvent.click(screen.getByText('settings.upgradeSecurityButton'));

    expect(await screen.findByText(/archive failed|settings\.upgradeSecurityError/)).toBeInTheDocument();
  });

  it('shows the current protection instead of the button once upgraded', () => {
    currentVaultIterations = 600000;
    renderSettings();
    expect(screen.queryByText('settings.upgradeSecurityButton')).not.toBeInTheDocument();
    expect(screen.getByText('settings.upgradeSecurityDone')).toBeInTheDocument();
  });

  it('offers nothing for an unencrypted binder', () => {
    currentIsEncrypted = false;
    renderSettings();
    expect(screen.queryByText('settings.upgradeSecurityButton')).not.toBeInTheDocument();
    expect(screen.queryByText('settings.upgradeSecurityDone')).not.toBeInTheDocument();
  });
});

describe('13: Settings checks new passphrases only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPlan = makePlan();
    mockGetVaultDir.mockResolvedValue('/fake/vault');
    mockGetProviderName.mockResolvedValue(null);
  });

  afterEach(() => {
    currentIsEncrypted = false;
  });

  const fillPassphrases = (...values: string[]) => {
    const inputs = document.querySelectorAll('input[type="password"]');
    values.forEach((value, i) => fireEvent.change(inputs[i], { target: { value } }));
  };

  it('refuses a short or common passphrase when adding encryption', async () => {
    render(<MemoryRouter><Settings /></MemoryRouter>);
    fireEvent.click(screen.getByText('settings.enableEncryption'));
    const submit = screen.getAllByText('settings.enableEncryption').at(-1)!;

    fillPassphrases('kestrel-fig', 'kestrel-fig');
    fireEvent.click(submit);
    // Once as the meter's hint, once as the error.
    expect(await screen.findAllByText('passphrase.tooShort')).toHaveLength(2);

    fillPassphrases('Password1234!', 'Password1234!');
    fireEvent.click(submit);
    expect(await screen.findAllByText('passphrase.tooCommon')).toHaveLength(2);
    expect(mockAddEncryption).not.toHaveBeenCalled();

    fillPassphrases('maple harbor lantern', 'maple harbor lantern');
    fireEvent.click(submit);
    await waitFor(() => expect(mockAddEncryption).toHaveBeenCalledWith('maple harbor lantern'));
  });

  it('refuses a weak new passphrase, but accepts an old short one as the current one', async () => {
    currentIsEncrypted = true;
    render(<MemoryRouter><Settings /></MemoryRouter>);
    fireEvent.click(screen.getByText('settings.changePassphrase'));
    const submit = screen.getByText('settings.changePassphraseButton');

    fillPassphrases('password', 'Password1234!', 'Password1234!');
    fireEvent.click(submit);
    expect(await screen.findAllByText('passphrase.tooCommon')).toHaveLength(2);
    expect(mockChangePassphrase).not.toHaveBeenCalled();

    fillPassphrases('password', 'maple harbor lantern', 'maple harbor lantern');
    fireEvent.click(submit);
    await waitFor(() => expect(mockChangePassphrase).toHaveBeenCalledWith('password', 'maple harbor lantern'));
  });
});
