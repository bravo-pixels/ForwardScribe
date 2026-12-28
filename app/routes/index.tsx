import { useSession, type LockReason } from '~/lib/session-context';
import { useNavigate } from 'react-router';
import { DecryptFailureHelp } from '~/components/DecryptFailureHelp';
import { useEffect, useState } from 'react';
import { Button } from '~/components/Button';
import { Input } from '~/components/Input';
import { Modal } from '~/components/Modal';
import { confirmAction } from '~/lib/confirm-action';
import { findPassphraseProblem, MIN_PASSPHRASE_LENGTH } from '~/lib/passphrase';
import { useLanguage } from '~/lib/language-context';
import {
  pickVaultDirectory,
  createProviderSubdir,
  getProviderName,
  setProviderName,
  getProviderTipShown,
  setProviderTipShown,
  getVaultDir,
  vaultExistsAt,
  type DetectedProvider,
} from '~/lib/vault-storage';
import { PassphraseStrengthMeter } from '~/components/PassphraseStrengthMeter';
import { ProviderSelectionScreen } from '~/components/ProviderSelectionScreen';
import { ProviderTipScreen } from '~/components/ProviderTipScreen';
import { VaultReadProblemScreen } from '~/components/VaultReadProblemScreen';
import { useAsyncAction } from '~/hooks/useAsyncAction';

const LOCK_REASONS = {
  'cannot-open': 'cannotOpen',
  'newer-version': 'newerVersion',
  'encryption-added': 'encryptionAdded',
  'encryption-removed': 'encryptionRemoved',
} as const satisfies Record<LockReason, string>;

export default function Index() {
  const { isLocked, vaultDirConfigured, isFirstRun, isEncrypted, vaultReadProblem, lockReason, hasUnsavedChanges, discardHeldChanges, chooseVaultDir, refreshFirstRunStatus, unlock, createNewPlan, createDemoPlan, error, clearError } = useSession();
  const navigate = useNavigate();
  const { t } = useLanguage();

  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [planTitle, setPlanTitle] = useState('My ForwardScribe');
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState('');
  const [showDemoConfirm, setShowDemoConfirm] = useState(false);
  const [skipEncryption, setSkipEncryption] = useState(false);
  const [providerTipPending, setProviderTipPending] = useState<{ providerName: string; vaultPath: string } | null>(null);
  const [showSwitchVaultProviderSelect, setShowSwitchVaultProviderSelect] = useState(false);
  const [showSwitchVaultConfirm, setShowSwitchVaultConfirm] = useState(false);
  const [switchVaultPath, setSwitchVaultPath] = useState<string | null>(null);
  const [switchVaultProviderName, setSwitchVaultProviderName] = useState<string | null>(null);
  const [switchVaultTargetExists, setSwitchVaultTargetExists] = useState<boolean | null>(null);
  const [problemVaultDir, setProblemVaultDir] = useState<string | null>(null);
  const [previousVaultDir, setPreviousVaultDir] = useState<string | null>(null);
  const [previousProviderName, setPreviousProviderName] = useState<string | null>(null);

  const vaultDirPicker = useAsyncAction(t('vaultSetup.errorGeneric'));
  const switchVaultPicker = useAsyncAction(t('welcome.switchVaultError'));
  const switchVaultConfirmAction = useAsyncAction(t('welcome.switchVaultError'));
  const switchBackAction = useAsyncAction(t('welcome.switchVaultError'));

  useEffect(() => {
    if (error) {
      setLoading(false);
    }
  }, [error]);

  useEffect(() => {
    if (!vaultReadProblem) return;
    setLoading(false);
    getVaultDir()
      .then(setProblemVaultDir)
      .catch((err) => console.error('Failed to load vault directory:', err));
  }, [vaultReadProblem]);

  const handlePickVaultDir = () =>
    vaultDirPicker.run(async () => {
      const dir = await pickVaultDirectory();
      if (dir) {
        await chooseVaultDir(dir);
      }
    });

  const handleSelectProvider = (provider: DetectedProvider) =>
    vaultDirPicker.run(async () => {
      const vaultPath = await createProviderSubdir(provider.path);
      await chooseVaultDir(vaultPath);
      await setProviderName(provider.name);

      const tipAlreadyShown = await getProviderTipShown();
      if (!tipAlreadyShown) {
        setProviderTipPending({ providerName: provider.name, vaultPath });
      }
    });

  const closeSwitchVaultModal = () => {
    setShowSwitchVaultProviderSelect(false);
    setShowSwitchVaultConfirm(false);
    setSwitchVaultPath(null);
    setSwitchVaultProviderName(null);
    setSwitchVaultTargetExists(null);
    switchVaultPicker.setError('');
    switchVaultConfirmAction.setError('');
  };

  // User-facing close (Cancel/X/backdrop/Escape). Distinct from closeSwitchVaultModal
  // itself, which handleConfirmSwitchVault also calls on success while its own busy
  // flag is still true — guarding closeSwitchVaultModal directly would block that too.
  // Don't let the user close the modal out from under an in-flight switch:
  // chooseVaultDir/setProviderName/refreshFirstRunStatus would still land and silently
  // repoint the app's vault after the user believed they'd backed out.
  const requestCloseSwitchVaultModal = () => {
    if (switchVaultConfirmAction.busy) return;
    closeSwitchVaultModal();
  };

  const handleSelectProviderForSwitch = (provider: DetectedProvider) =>
    switchVaultPicker.run(async () => {
      const vaultPath = await createProviderSubdir(provider.path);
      setSwitchVaultPath(vaultPath);
      setSwitchVaultProviderName(provider.name);
      setSwitchVaultTargetExists(await vaultExistsAt(vaultPath));
      setShowSwitchVaultProviderSelect(false);
      setShowSwitchVaultConfirm(true);
    });

  const handleSelectCustomForSwitch = () =>
    switchVaultPicker.run(async () => {
      const dir = await pickVaultDirectory();
      if (dir) {
        setSwitchVaultPath(dir);
        setSwitchVaultProviderName(null);
        setSwitchVaultTargetExists(await vaultExistsAt(dir));
        setShowSwitchVaultProviderSelect(false);
        setShowSwitchVaultConfirm(true);
      }
    });

  const handleConfirmSwitchVault = () => {
    if (!switchVaultPath) return;
    return switchVaultConfirmAction.run(async () => {
      const priorVaultDir = await getVaultDir();
      const priorProviderName = await getProviderName();
      await chooseVaultDir(switchVaultPath);
      await setProviderName(switchVaultProviderName);
      await refreshFirstRunStatus();
      setPreviousVaultDir(priorVaultDir);
      setPreviousProviderName(priorProviderName);
      closeSwitchVaultModal();
    });
  };

  const handleSwitchBackToPreviousVault = () => {
    if (!previousVaultDir) return;
    return switchBackAction.run(async () => {
      await chooseVaultDir(previousVaultDir);
      await setProviderName(previousProviderName);
      await refreshFirstRunStatus();
      setPreviousVaultDir(null);
      setPreviousProviderName(null);
    });
  };

  const handleProviderTipContinue = async () => {
    try {
      await setProviderTipShown(true);
    } catch (err) {
      console.error('Failed to record that the provider tip was shown:', err);
    }
    setProviderTipPending(null);
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLocalError('');
    clearError();

    try {
      await unlock(isEncrypted ? passphrase : undefined);
      navigate('/dashboard');
    } catch (err) {
      setLoading(false);
    }
  };

  const handleDiscardHeldChanges = async () => {
    if (!(await confirmAction(t('unsavedChanges.discardConfirm')))) return;
    await discardHeldChanges();
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    clearError();

    if (!skipEncryption && passphrase) {
      if (passphrase !== confirmPassphrase) {
        setLocalError(t('welcome.errorPassphraseMismatch'));
        return;
      }

      const problem = findPassphraseProblem(passphrase);
      if (problem) {
        setLocalError(t(`passphrase.${problem}`, { min: MIN_PASSPHRASE_LENGTH }));
        return;
      }
    }

    if (skipEncryption && passphrase) {
      setLocalError(t('welcome.errorPassphraseWithSkipEncryption'));
      return;
    }

    setLoading(true);

    try {
      await createNewPlan(planTitle, skipEncryption ? undefined : passphrase || undefined);
      navigate('/dashboard');
    } catch (err) {
      setLoading(false);
    }
  };

  const handleLoadDemo = async () => {
    if (!showDemoConfirm) {
      setShowDemoConfirm(true);
      return;
    }

    setLocalError('');
    clearError();

    if (!skipEncryption && passphrase && passphrase !== confirmPassphrase) {
      setLocalError(t('welcome.errorPassphraseMismatch'));
      return;
    }

    const problem = !skipEncryption && passphrase ? findPassphraseProblem(passphrase) : null;
    if (problem) {
      setLocalError(t(`passphrase.${problem}`, { min: MIN_PASSPHRASE_LENGTH }));
      return;
    }

    if (skipEncryption && passphrase) {
      setLocalError(t('welcome.errorPassphraseWithSkipEncryption'));
      return;
    }

    setLoading(true);

    try {
      await createDemoPlan(skipEncryption ? undefined : passphrase || undefined);
      navigate('/dashboard');
    } catch (err) {
      setLoading(false);
    }
  };

  if (vaultDirConfigured === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="text-gray-600 dark:text-gray-400">{t('common.loading')}</div>
      </div>
    );
  }

  if (providerTipPending) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <img
              src="/forwardscribe.png"
              alt="ForwardScribe"
              className="w-64 mx-auto mb-4"
            />
          </div>
          <ProviderTipScreen
            providerName={providerTipPending.providerName}
            vaultPath={providerTipPending.vaultPath}
            onContinue={handleProviderTipContinue}
          />
        </div>
      </div>
    );
  }

  if (vaultDirConfigured === false) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <img
              src="/forwardscribe.png"
              alt="ForwardScribe"
              className="w-64 mx-auto mb-4"
            />
          </div>

          <ProviderSelectionScreen
            onSelectProvider={handleSelectProvider}
            onSelectCustom={handlePickVaultDir}
            busy={vaultDirPicker.busy}
            error={vaultDirPicker.error}
          />
        </div>
      </div>
    );
  }

  if (isFirstRun === null && !vaultReadProblem) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="text-gray-600 dark:text-gray-400">{t('common.loading')}</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <img
            src="/forwardscribe.png"
            alt="ForwardScribe"
            className="w-64 mx-auto mb-4"
          />
          <p className="text-gray-600 dark:text-gray-400">
            {isFirstRun ? t('welcome.tagline') : t('welcome.welcomeBack')}
          </p>
        </div>

        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8">
          {previousVaultDir && (
            <div className="flex items-center justify-between gap-3 p-3 mb-6 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg text-sm text-blue-800 dark:text-blue-200">
              <span>{vaultReadProblem ? t('vaultReadProblem.switchedFolderNotice') : t('welcome.wrongVaultNotice')}</span>
              <button
                type="button"
                onClick={handleSwitchBackToPreviousVault}
                disabled={switchBackAction.busy}
                className="font-medium underline whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {switchBackAction.busy ? t('welcome.switchVaultSwitching') : t('welcome.switchBackLink')}
              </button>
            </div>
          )}

          {switchBackAction.error && (
            <div className="p-3 mb-6 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
              {switchBackAction.error}
            </div>
          )}

          {isLocked && hasUnsavedChanges && (
            <div role="alert" className="p-3 mb-6 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-800 dark:text-red-200">
              <p className="font-medium mb-1">{t('unsavedChanges.heldTitle')}</p>
              <p>{isEncrypted ? t('unsavedChanges.heldDescription') : t('unsavedChanges.heldDescriptionNoEncryption')}</p>
              <button
                type="button"
                onClick={handleDiscardHeldChanges}
                disabled={loading}
                className="mt-2 font-medium underline cursor-pointer disabled:opacity-50"
              >
                {t('unsavedChanges.discard')}
              </button>
            </div>
          )}

          {lockReason && !hasUnsavedChanges && (
            <div role="alert" className="p-3 mb-6 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
              <p className="font-medium mb-1">{t('lockReason.title')}</p>
              <p>{t(`lockReason.${LOCK_REASONS[lockReason]}`)}</p>
            </div>
          )}

          {vaultReadProblem ? (
            <VaultReadProblemScreen
              problem={vaultReadProblem}
              vaultDir={problemVaultDir}
              onRetry={refreshFirstRunStatus}
              onChooseFolder={() => setShowSwitchVaultProviderSelect(true)}
            />
          ) : isFirstRun ? (
            <form onSubmit={handleSetup} className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
                  {t('welcome.createTitle')}
                </h2>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                  {t('welcome.createDescription')}
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                  {t('welcome.expectingExisting')}
                </p>
              </div>

              <Input
                label={t('welcome.binderTitle')}
                type="text"
                value={planTitle}
                onChange={(e) => setPlanTitle(e.target.value)}
                placeholder={t('welcome.binderTitlePlaceholder')}
                required
              />

              <div className="space-y-3">
                <div className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <input
                    type="checkbox"
                    id="skipEncryption"
                    checked={skipEncryption}
                    onChange={(e) => {
                      setSkipEncryption(e.target.checked);
                      if (e.target.checked) {
                        setPassphrase('');
                        setConfirmPassphrase('');
                      }
                    }}
                    className="mt-1"
                  />
                  <label htmlFor="skipEncryption" className="text-sm text-gray-700 dark:text-gray-300 cursor-pointer flex-1">
                    <span className="font-medium">{t('welcome.skipEncryptionLabel')}</span>
                    <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                      {t('welcome.skipEncryptionDescription')}
                    </p>
                  </label>
                </div>

                {skipEncryption && (
                  <div className="p-3 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
                    <p className="font-medium mb-1">{t('welcome.warningNoEncryptionTitle')}</p>
                    <p>
                      {t('welcome.warningNoEncryptionDescription')}
                    </p>
                  </div>
                )}
              </div>

              {!skipEncryption && (
                <>
                  <div>
                    <Input
                      label={t('welcome.passphraseLabel')}
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder={t('welcome.passphrasePlaceholder')}
                      revealable
                    />
                    <PassphraseStrengthMeter passphrase={passphrase} />
                  </div>

                  {passphrase && (
                    <Input
                      label={t('welcome.confirmPassphrase')}
                      type="password"
                      value={confirmPassphrase}
                      onChange={(e) => setConfirmPassphrase(e.target.value)}
                      placeholder={t('welcome.confirmPassphrasePlaceholder')}
                      revealable
                    />
                  )}
                </>
              )}

              {(localError || error) && (
                <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
                  {localError || error}
                </div>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={loading || (!skipEncryption && !passphrase)}
              >
                {loading ? t('welcome.creating') : t('welcome.createButton')}
              </Button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-300 dark:border-gray-600"></div>
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="px-2 bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400">OR</span>
                </div>
              </div>

              <div className="space-y-3">
                <Button
                  type="button"
                  onClick={handleLoadDemo}
                  className="w-full bg-gray-100 dark:bg-gray-800 !text-black hover:bg-gray-200 dark:hover:bg-gray-700 border-2 border-gray-300 dark:border-gray-600"
                  disabled={loading}
                >
                  {t('welcome.loadDemoData')}
                </Button>

                {showDemoConfirm && (
                  <div className="p-3 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
                    <p className="font-medium mb-1">{t('welcome.confirmDemoTitle')}</p>
                    <p className="mb-2">
                      {t('welcome.confirmDemoDescription')}
                    </p>
                    <p className="text-xs">
                      {t('welcome.confirmDemoHint')}
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-4 p-4 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg text-sm text-blue-800 dark:text-blue-200">
                <strong>{t('welcome.importantNote')}</strong> {t('welcome.importantNoteText')}
              </div>
            </form>
          ) : (
            <form onSubmit={handleUnlock} className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">
                  {t('welcome.unlockTitle')}
                </h2>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {isEncrypted
                    ? t('welcome.unlockDescription')
                    : t('welcome.unlockDescriptionNoEncryption')}
                </p>
              </div>

              {isEncrypted && (
                <Input
                  label={t('welcome.passphrase')}
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder={t('welcome.passphrasePlaceholder')}
                  autoFocus
                  required
                  revealable
                />
              )}

              {!isEncrypted && (
                <div className="p-3 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
                  <p className="font-medium mb-1">{t('welcome.warningUnlockNoEncryption')}</p>
                  <p>
                    {t('welcome.warningUnlockNoEncryptionDescription')}
                  </p>
                </div>
              )}

              {error && (
                <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}
              <DecryptFailureHelp message={error} />

              <Button
                type="submit"
                className="w-full"
                disabled={loading}
              >
                {loading ? t('welcome.unlocking') : t('welcome.unlockButton')}
              </Button>
            </form>
          )}
        </div>

        {!vaultReadProblem && (
          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => setShowSwitchVaultProviderSelect(true)}
              className="text-sm text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {t('welcome.switchVaultLink')}
            </button>
          </div>
        )}

        <div className="mt-8 text-center text-sm text-gray-600 dark:text-gray-400">
          {!vaultReadProblem && (
            <p>
              {(isFirstRun ? !skipEncryption : isEncrypted) ? t('welcome.localStorageNote') : t('welcome.localStorageNoteUnencrypted')}
            </p>
          )}
          <p className="mt-1">
            {t('welcome.noServerNote')}
          </p>
        </div>
      </div>

      <Modal
        isOpen={showSwitchVaultProviderSelect}
        onClose={requestCloseSwitchVaultModal}
        title={t('welcome.switchVaultTitle')}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {t('welcome.switchVaultDescription')}
          </p>

          <ProviderSelectionScreen
            onSelectProvider={handleSelectProviderForSwitch}
            onSelectCustom={handleSelectCustomForSwitch}
            busy={switchVaultPicker.busy}
            error={switchVaultPicker.error}
          />
        </div>
      </Modal>

      <Modal
        isOpen={showSwitchVaultConfirm}
        onClose={requestCloseSwitchVaultModal}
        title={t('welcome.switchVaultTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={requestCloseSwitchVaultModal} disabled={switchVaultConfirmAction.busy}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleConfirmSwitchVault} disabled={!switchVaultPath || switchVaultConfirmAction.busy}>
              {switchVaultConfirmAction.busy ? t('welcome.switchVaultSwitching') : t('welcome.switchVaultConfirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {switchVaultPath && (
            <div className="p-3 bg-gray-50 dark:bg-gray-900 rounded-lg">
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t('welcome.switchVaultChosenFolder')}
                {switchVaultProviderName && ` · ${switchVaultProviderName}`}
              </p>
              <p className="text-sm text-gray-900 dark:text-gray-100 font-mono break-all">{switchVaultPath}</p>
            </div>
          )}

          {switchVaultTargetExists === true && (
            <div className="p-3 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg text-sm text-blue-800 dark:text-blue-200">
              {t('welcome.switchVaultExistingNote')}
            </div>
          )}

          {switchVaultTargetExists === false && (
            <div className="p-3 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
              {t('welcome.switchVaultEmptyWarning')}
            </div>
          )}

          {switchVaultConfirmAction.error && (
            <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
              {switchVaultConfirmAction.error}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
