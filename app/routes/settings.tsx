import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { AppLayout } from '~/components/AppLayout';
import { Card } from '~/components/Card';
import { Button } from '~/components/Button';
import { Input } from '~/components/Input';
import { Modal } from '~/components/Modal';
import { useSession } from '~/lib/session-context';
import { useToast } from '~/lib/toast-context';
import { useLanguage } from '~/lib/language-context';
import { calculatePassphraseStrength, PBKDF2_ITERATIONS_CURRENT } from '~/lib/crypto';
import { confirmAction } from '~/lib/confirm-action';
import { CheckCircle2, AlertTriangle, Github, FolderOpen, ShieldCheck, Download } from 'lucide-react';
import { APP_VERSION, RELEASES_ADDRESS, SOURCE_ADDRESS, openReleasesPage } from '~/lib/releases';
import { usePlanUpdater } from '~/hooks/usePlanUpdater';
import { useAsyncAction } from '~/hooks/useAsyncAction';
import { useClearAuditLog } from '~/hooks/useClearAuditLog';
import {
  getVaultDir,
  setVaultDir,
  pickVaultDirectory,
  getProviderName,
  setProviderName,
  createProviderSubdir,
  type DetectedProvider,
} from '~/lib/vault-storage';
import { ProviderSelectionScreen } from '~/components/ProviderSelectionScreen';

export default function Settings() {
  const { plan, isEncrypted, addEncryption, changePassphrase, vaultIterations, upgradeVaultSecurity, resetPlan } = useSession();
  const { updatePlan } = usePlanUpdater();
  const { showToast } = useToast();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [showEncryptionModal, setShowEncryptionModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');

  const [showChangePassphraseModal, setShowChangePassphraseModal] = useState(false);
  const [currentPassphraseInput, setCurrentPassphraseInput] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmNewPassphrase, setConfirmNewPassphrase] = useState('');

  const [binderTitle, setBinderTitle] = useState(plan?.title ?? '');

  useEffect(() => {
    if (plan) setBinderTitle(plan.title);
  }, [plan?.title]);

  const [vaultDir, setVaultDirState] = useState<string | null>(null);
  const [providerName, setProviderNameState] = useState<string | null>(null);
  const [pendingVaultDir, setPendingVaultDir] = useState<string | null>(null);
  const [pendingProviderName, setPendingProviderName] = useState<string | null>(null);
  const [showProviderReselection, setShowProviderReselection] = useState(false);
  const [showChangeLocationModal, setShowChangeLocationModal] = useState(false);
  const [hasMovedVaultFile, setHasMovedVaultFile] = useState(false);

  const vaultLocationPicker = useAsyncAction(t('settings.changeLocationError'));
  const vaultLocationChangeAction = useAsyncAction(t('settings.changeLocationError'));
  const addEncryptionAction = useAsyncAction(t('settings.encryptionError'));
  const changePassphraseAction = useAsyncAction(t('settings.changePassphraseError'));
  const upgradeSecurityAction = useAsyncAction(t('settings.upgradeSecurityError'));
  const checkUpdatesAction = useAsyncAction(t('settings.checkForUpdatesError'));

  const { clearAuditLog } = useClearAuditLog(plan);

  useEffect(() => {
    getVaultDir()
      .then(setVaultDirState)
      .catch((err) => console.error('Failed to load vault directory:', err));
    getProviderName()
      .then(setProviderNameState)
      .catch((err) => console.error('Failed to load vault provider:', err));
  }, []);

  const closeChangeLocationModal = () => {
    setShowChangeLocationModal(false);
    setPendingVaultDir(null);
    setPendingProviderName(null);
    setHasMovedVaultFile(false);
    vaultLocationChangeAction.setError('');
  };

  const handleSelectProviderForReselection = (provider: DetectedProvider) =>
    vaultLocationPicker.run(async () => {
      const vaultPath = await createProviderSubdir(provider.path);
      setPendingVaultDir(vaultPath);
      setPendingProviderName(provider.name);
      setShowProviderReselection(false);
      setShowChangeLocationModal(true);
    });

  const handleSelectCustomForReselection = () =>
    vaultLocationPicker.run(async () => {
      const dir = await pickVaultDirectory();
      if (dir) {
        setPendingVaultDir(dir);
        setPendingProviderName(null);
        setShowProviderReselection(false);
        setShowChangeLocationModal(true);
      }
    });

  const handleConfirmVaultDirChange = () => {
    if (!pendingVaultDir || !hasMovedVaultFile) return;
    return vaultLocationChangeAction.run(async () => {
      await setVaultDir(pendingVaultDir);
      await setProviderName(pendingProviderName);
      setVaultDirState(pendingVaultDir);
      setProviderNameState(pendingProviderName);
      closeChangeLocationModal();
      showToast(t('settings.vaultLocation'), 'success');
    });
  };

  if (!plan) return null;

  const strength = passphrase ? calculatePassphraseStrength(passphrase) : null;
  const newPassphraseStrength = newPassphrase ? calculatePassphraseStrength(newPassphrase) : null;

  const handleUpdateBinderTitle = async () => {
    const trimmed = binderTitle.trim();
    if (!trimmed || trimmed === plan.title) return;
    await updatePlan({ ...plan, title: trimmed }, t('settings.binderNameUpdated'));
  };

  const handleAddEncryption = () => {
    if (passphrase !== confirmPassphrase) {
      addEncryptionAction.setError(t('settings.passphraseMismatch'));
      return;
    }

    if (passphrase.length < 8) {
      addEncryptionAction.setError(t('settings.passphraseMinLength'));
      return;
    }

    return addEncryptionAction.run(async () => {
      await addEncryption(passphrase);
      setShowEncryptionModal(false);
      setPassphrase('');
      setConfirmPassphrase('');
      showToast(t('settings.encryptionSuccess'), 'success');
    });
  };

  const closeChangePassphraseModal = () => {
    setShowChangePassphraseModal(false);
    setCurrentPassphraseInput('');
    setNewPassphrase('');
    setConfirmNewPassphrase('');
    changePassphraseAction.setError('');
  };

  const handleChangePassphrase = () => {
    if (newPassphrase !== confirmNewPassphrase) {
      changePassphraseAction.setError(t('settings.passphraseMismatch'));
      return;
    }

    if (newPassphrase.length < 8) {
      changePassphraseAction.setError(t('settings.passphraseMinLength'));
      return;
    }

    return changePassphraseAction.run(async () => {
      await changePassphrase(currentPassphraseInput, newPassphrase);
      closeChangePassphraseModal();
      showToast(t('settings.changePassphraseSuccess'), 'success');
    });
  };

  const handleUpgradeSecurity = () =>
    upgradeSecurityAction.run(async () => {
      if (!(await confirmAction(t('settings.upgradeSecurityConfirm')))) return;
      await upgradeVaultSecurity();
      showToast(t('settings.upgradeSecuritySuccess'), 'success');
    });

  const canUpgradeSecurity = vaultIterations !== null && vaultIterations < PBKDF2_ITERATIONS_CURRENT;

  const handleToggleEncryptionWarning = async () => {
    const updatedPlan = {
      ...plan,
      preferences: {
        ...plan.preferences,
        showEncryptionWarning: !plan.preferences.showEncryptionWarning,
      },
    };
    await updatePlan(updatedPlan, 'Preference updated');
  };

  const handleUpdateAuditRetention = async (retention: 'all' | '30d' | '90d' | '1000') => {
    const updatedPlan = {
      ...plan,
      preferences: {
        ...plan.preferences,
        auditLogRetention: retention,
      },
    };
    await updatePlan(updatedPlan, 'Audit retention policy updated');
  };

  const handleUpdateAutoLockMinutes = async (minutes: number) => {
    const updatedPlan = {
      ...plan,
      preferences: {
        ...plan.preferences,
        autoLockMinutes: minutes,
      },
    };
    await updatePlan(updatedPlan, 'Auto-lock timeout updated');
  };

  const handleDeletePlan = async () => {
    try {
      await resetPlan();
      setShowDeleteModal(false);
      navigate('/');
    } catch (err) {
      showToast(t('settings.deleteFailure'), 'error');
    }
  };

  return (
    <AppLayout>
      <div className="space-y-4 sm:space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">{t('settings.title')}</h1>
          <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400 mt-2">{t('settings.description')}</p>
        </div>

        <Card>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">{t('settings.binderName')}</h2>
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t('settings.binderNameDesc')}
            </p>
            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="flex-1">
                <Input
                  label={t('welcome.binderTitle')}
                  type="text"
                  value={binderTitle}
                  onChange={(e) => setBinderTitle(e.target.value)}
                  placeholder={t('welcome.binderTitlePlaceholder')}
                />
              </div>
              <Button
                onClick={handleUpdateBinderTitle}
                disabled={!binderTitle.trim() || binderTitle.trim() === plan.title}
                className="sm:w-auto"
              >
                {t('common.save')}
              </Button>
            </div>
          </div>
        </Card>

        <Card>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">{t('settings.encryption')}</h2>
          <div className="space-y-4">
            {isEncrypted ? (
              <div className="space-y-4">
                <div className="p-4 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-6 h-6 text-green-600 dark:text-green-400 flex-shrink-0" />
                    <div className="flex-1">
                      <p className="font-semibold text-green-900 dark:text-green-100">{t('settings.encryptionEnabled')}</p>
                      <p className="text-sm text-green-800 dark:text-green-200 mt-1">
                        {t('settings.encryptionEnabledDesc')}
                      </p>
                    </div>
                  </div>
                </div>
                {canUpgradeSecurity ? (
                  <div className="p-4 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg space-y-3">
                    <div className="flex items-start gap-3">
                      <ShieldCheck className="w-6 h-6 text-blue-600 dark:text-blue-400 flex-shrink-0" />
                      <div className="flex-1 space-y-2">
                        <p className="font-semibold text-blue-900 dark:text-blue-100">{t('settings.upgradeSecurityTitle')}</p>
                        <p className="text-sm text-blue-800 dark:text-blue-200">{t('settings.upgradeSecurityDesc')}</p>
                        <p className="text-sm text-blue-800 dark:text-blue-200">
                          <strong>{t('settings.upgradeSecurityWarningTitle')}</strong> {t('settings.upgradeSecurityWarning')}
                        </p>
                      </div>
                    </div>
                    <Button onClick={handleUpgradeSecurity} disabled={upgradeSecurityAction.busy}>
                      {upgradeSecurityAction.busy ? t('common.loading') : t('settings.upgradeSecurityButton')}
                    </Button>
                    {upgradeSecurityAction.error && (
                      <p className="text-sm text-red-600 dark:text-red-400">{upgradeSecurityAction.error}</p>
                    )}
                  </div>
                ) : vaultIterations !== null && (
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {t('settings.upgradeSecurityDone', { rounds: vaultIterations.toLocaleString('en-US') })}
                  </p>
                )}
                <Button variant="secondary" onClick={() => setShowChangePassphraseModal(true)}>
                  {t('settings.changePassphrase')}
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-6 h-6 text-yellow-600 dark:text-yellow-400 flex-shrink-0" />
                    <div className="flex-1">
                      <p className="font-semibold text-yellow-900 dark:text-yellow-100">{t('settings.encryptionDisabled')}</p>
                      <p className="text-sm text-yellow-800 dark:text-yellow-200 mt-1">
                        {t('settings.encryptionDisabledDesc')}
                      </p>
                    </div>
                  </div>
                </div>
                <Button onClick={() => setShowEncryptionModal(true)} className="bg-green-600 hover:bg-green-700">
                  {t('settings.enableEncryption')}
                </Button>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">{t('settings.preferences')}</h2>
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
              <div>
                <p className="font-medium text-gray-900 dark:text-gray-100">{t('settings.showEncryptionWarning')}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                  {t('settings.showEncryptionWarningDesc')}
                </p>
              </div>
              <button
                onClick={handleToggleEncryptionWarning}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  plan.preferences.showEncryptionWarning ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    plan.preferences.showEncryptionWarning ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
              <div className="mb-3">
                <p className="font-medium text-gray-900 dark:text-gray-100">{t('settings.autoLockTimeout')}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                  {t('settings.autoLockTimeoutDesc')}
                </p>
              </div>
              <div className="flex gap-3 flex-wrap sm:flex-nowrap">
                {[5, 10, 15, 30, 60].map((minutes) => (
                  <button
                    key={minutes}
                    onClick={() => handleUpdateAutoLockMinutes(minutes)}
                    className={`flex-1 px-4 py-2 text-sm sm:text-base rounded-lg border-2 transition-all ${
                      (plan.preferences.autoLockMinutes ?? 10) === minutes
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-medium'
                        : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:border-gray-400 dark:hover:border-gray-500'
                    }`}
                  >
                    {t(`settings.autoLockOptions.${minutes}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
              <div className="mb-3">
                <p className="font-medium text-gray-900 dark:text-gray-100">{t('settings.auditLogRetention')}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                  {t('settings.auditLogRetentionDesc')}
                </p>
              </div>
              <div className="flex gap-3 flex-wrap">
                {['all', '30d', '90d', '1000'].map((option) => (
                  <button
                    key={option}
                    onClick={() => handleUpdateAuditRetention(option as any)}
                    className={`flex-1 px-4 py-2 text-sm sm:text-base rounded-lg border-2 transition-all ${
                      (plan.preferences.auditLogRetention || 'all') === option
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-medium'
                        : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:border-gray-400 dark:hover:border-gray-500'
                    }`}
                  >
                    {t(`settings.retention.${option}`)}
                  </button>
                ))}
                <Button
                  variant="danger"
                  onClick={clearAuditLog}
                  disabled={!plan.auditLogs || plan.auditLogs.length === 0}
                  className="flex-shrink-0"
                >
                  {t('auditLog.clearAll')}
                </Button>
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">{t('settings.vaultLocation')}</h2>
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t('settings.vaultLocationDesc')}
            </p>

            <div className="flex items-start gap-3 p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
              <FolderOpen className="w-5 h-5 text-gray-500 dark:text-gray-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t('settings.vaultLocationCurrent')}
                  {providerName && ` · ${providerName}`}
                </p>
                <p className="text-sm text-gray-900 dark:text-gray-100 font-mono break-all">
                  {vaultDir ?? t('common.loading')}
                </p>
              </div>
            </div>

            {vaultLocationPicker.error && !showChangeLocationModal && (
              <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
                {vaultLocationPicker.error}
              </div>
            )}

            <Button onClick={() => setShowProviderReselection(true)}>
              {t('settings.changeLocation')}
            </Button>

            <p className="text-xs text-gray-500 dark:text-gray-400">
              {t('settings.syncConflictNote')}
            </p>
          </div>
        </Card>

        {showProviderReselection && (
          <Modal
            isOpen={showProviderReselection}
            onClose={() => {
              setShowProviderReselection(false);
              vaultLocationPicker.setError('');
            }}
            title={t('settings.changeLocation')}
          >
            <ProviderSelectionScreen
              onSelectProvider={handleSelectProviderForReselection}
              onSelectCustom={handleSelectCustomForReselection}
              busy={vaultLocationPicker.busy}
              error={vaultLocationPicker.error}
            />
          </Modal>
        )}

        <Card>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">{t('settings.aboutSupport')}</h2>
          <div className="space-y-4">
            <p className="text-gray-700 dark:text-gray-300">
              {t('settings.aboutDescription')}
            </p>

            <div className="flex items-center gap-3 p-4 bg-gray-50 dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700">
              <Github className="w-6 h-6 text-gray-700 dark:text-gray-300" />
              <div className="flex-1">
                <p className="font-medium text-gray-900 dark:text-gray-100">{t('settings.sourceCode')}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400 select-text">{SOURCE_ADDRESS}</p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-4 bg-gray-50 dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700">
              <Download className="w-6 h-6 text-gray-700 dark:text-gray-300 flex-shrink-0" />
              <div className="flex-1 space-y-2">
                <p className="font-medium text-gray-900 dark:text-gray-100">{t('settings.appVersion', { version: APP_VERSION })}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400">{t('settings.checkForUpdatesDesc')}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400 select-text">{RELEASES_ADDRESS}</p>
                <Button variant="secondary" onClick={() => checkUpdatesAction.run(openReleasesPage)} disabled={checkUpdatesAction.busy}>
                  {t('settings.checkForUpdates')}
                </Button>
                {checkUpdatesAction.error && (
                  <p className="text-sm text-red-600 dark:text-red-400">{checkUpdatesAction.error}</p>
                )}
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <div className="border-2 border-red-200 dark:border-red-800 rounded-lg p-6 bg-red-50 dark:bg-red-950">
            <h3 className="font-semibold text-red-900 dark:text-red-100 mb-2">{t('settings.dangerZone')}</h3>
            <p className="text-sm text-red-800 dark:text-red-200 mb-4">
              {t('settings.dangerZoneDesc')}
            </p>
            <Button
              onClick={() => setShowDeleteModal(true)}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {t('settings.deletePlan')}
            </Button>
          </div>
        </Card>
      </div>

      <Modal
        isOpen={showEncryptionModal}
        onClose={() => {
          setShowEncryptionModal(false);
          setPassphrase('');
          setConfirmPassphrase('');
          addEncryptionAction.setError('');
        }}
        title={t('settings.enableEncryptionTitle')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setShowEncryptionModal(false);
                setPassphrase('');
                setConfirmPassphrase('');
                addEncryptionAction.setError('');
              }}
            >
              {t('settings.cancel')}
            </Button>
            <Button onClick={handleAddEncryption} disabled={addEncryptionAction.busy}>
              {addEncryptionAction.busy ? t('common.loading') : t('settings.enableEncryption')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-gray-700 dark:text-gray-300">
            {t('settings.createPassphrase')}
          </p>

          {addEncryptionAction.error && (
            <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-800 dark:text-red-200">
              {addEncryptionAction.error}
            </div>
          )}

          <Input
            label={t('settings.enterPassphrase')}
            type="password"
            value={passphrase}
            onChange={e => setPassphrase(e.target.value)}
            placeholder={t('settings.passphraseHint')}
            revealable
          />

          {strength && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">{t('settings.passphraseStrength')}</span>
                <span className={`font-medium ${
                  strength.score >= 4 ? 'text-green-600 dark:text-green-400' :
                  strength.score >= 3 ? 'text-yellow-600 dark:text-yellow-400' :
                  'text-red-600 dark:text-red-400'
                }`}>
                  {strength.score >= 4 ? t('settings.strengthVeryStrong') :
                   strength.score >= 3 ? t('settings.strengthStrong') :
                   strength.score >= 2 ? t('settings.strengthMedium') :
                   t('settings.strengthWeak')}
                </span>
              </div>
              <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    strength.score >= 4 ? 'bg-green-600' :
                    strength.score >= 3 ? 'bg-yellow-600' :
                    'bg-red-600'
                  }`}
                  style={{ width: `${(strength.score / 5) * 100}%` }}
                />
              </div>
            </div>
          )}

          <Input
            label={t('settings.confirmPassphrase')}
            type="password"
            value={confirmPassphrase}
            onChange={e => setConfirmPassphrase(e.target.value)}
            placeholder={t('settings.passphraseHint')}
            revealable
          />

          <div className="p-4 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg">
            <p className="text-sm text-yellow-800 dark:text-yellow-200 font-medium">
              {t('settings.passphraseWarning')}
            </p>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showChangePassphraseModal}
        onClose={closeChangePassphraseModal}
        title={t('settings.changePassphraseTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={closeChangePassphraseModal}>
              {t('settings.cancel')}
            </Button>
            <Button
              onClick={handleChangePassphrase}
              disabled={changePassphraseAction.busy || !currentPassphraseInput || !newPassphrase || !confirmNewPassphrase}
            >
              {changePassphraseAction.busy ? t('common.loading') : t('settings.changePassphraseButton')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-gray-700 dark:text-gray-300">
            {t('settings.changePassphraseDesc')}
          </p>

          {changePassphraseAction.error && (
            <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-800 dark:text-red-200">
              {changePassphraseAction.error}
            </div>
          )}

          <Input
            label={t('settings.currentPassphrase')}
            type="password"
            value={currentPassphraseInput}
            onChange={e => setCurrentPassphraseInput(e.target.value)}
            placeholder={t('settings.currentPassphrasePlaceholder')}
            revealable
            autoFocus
          />

          <Input
            label={t('settings.newPassphrase')}
            type="password"
            value={newPassphrase}
            onChange={e => setNewPassphrase(e.target.value)}
            placeholder={t('settings.passphraseHint')}
            revealable
          />

          {newPassphraseStrength && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">{t('settings.passphraseStrength')}</span>
                <span className={`font-medium ${
                  newPassphraseStrength.score >= 4 ? 'text-green-600 dark:text-green-400' :
                  newPassphraseStrength.score >= 3 ? 'text-yellow-600 dark:text-yellow-400' :
                  'text-red-600 dark:text-red-400'
                }`}>
                  {newPassphraseStrength.score >= 4 ? t('settings.strengthVeryStrong') :
                   newPassphraseStrength.score >= 3 ? t('settings.strengthStrong') :
                   newPassphraseStrength.score >= 2 ? t('settings.strengthMedium') :
                   t('settings.strengthWeak')}
                </span>
              </div>
              <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    newPassphraseStrength.score >= 4 ? 'bg-green-600' :
                    newPassphraseStrength.score >= 3 ? 'bg-yellow-600' :
                    'bg-red-600'
                  }`}
                  style={{ width: `${(newPassphraseStrength.score / 5) * 100}%` }}
                />
              </div>
            </div>
          )}

          <Input
            label={t('settings.confirmNewPassphrase')}
            type="password"
            value={confirmNewPassphrase}
            onChange={e => setConfirmNewPassphrase(e.target.value)}
            placeholder={t('settings.passphraseHint')}
            revealable
          />

          <div className="p-4 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg">
            <p className="text-sm text-yellow-800 dark:text-yellow-200 font-medium">
              {t('settings.passphraseWarning')}
            </p>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        title={t('settings.deletePlanTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowDeleteModal(false)}>
              {t('settings.cancel')}
            </Button>
            <Button onClick={handleDeletePlan} className="bg-red-600 hover:bg-red-700 text-white">
              {t('settings.deletePlanButton')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="p-4 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg">
            <div className="flex gap-3">
              <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400 flex-shrink-0" />
              <div>
                <p className="font-semibold text-red-900 dark:text-red-100">{t('common.warning')}</p>
                <p className="text-sm text-red-800 dark:text-red-200 mt-1">
                  {t('settings.deletePlanConfirm')}
                </p>
              </div>
            </div>
          </div>

          <div className="pl-3">
            <ul className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
              <li className="flex items-start gap-2">
                <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                <span>{t('settings.deleteItems.allContactsNotifications')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                <span>{t('settings.deleteItems.accessDevices')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                <span>{t('settings.deleteItems.accountsSubscriptions')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                <span>{t('settings.deleteItems.documentLocations')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                <span>{t('settings.deleteItems.estatePlanning')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                <span>{t('settings.deleteItems.emergencyInfo')}</span>
              </li>
            </ul>
          </div>

          <div className="p-4 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg">
            <p className="text-sm text-yellow-800 dark:text-yellow-200 font-medium">
              {t('settings.deleteFinalWarning')}
            </p>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showChangeLocationModal}
        onClose={closeChangeLocationModal}
        title={t('settings.changeLocationTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={closeChangeLocationModal}>
              {t('settings.cancel')}
            </Button>
            <Button onClick={handleConfirmVaultDirChange} disabled={vaultLocationChangeAction.busy || !hasMovedVaultFile}>
              {vaultLocationChangeAction.busy ? t('common.loading') : t('settings.changeLocationConfirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {t('settings.vaultLocationCurrent')}
              {pendingProviderName && ` · ${pendingProviderName}`}
            </p>
            <p className="text-sm text-gray-900 dark:text-gray-100 font-mono break-all">{pendingVaultDir}</p>
          </div>

          <div className="p-4 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg">
            <div className="flex gap-3">
              <AlertTriangle className="w-6 h-6 text-yellow-600 dark:text-yellow-400 flex-shrink-0" />
              <p className="text-sm text-yellow-800 dark:text-yellow-200">
                {t('settings.changeLocationWarning')}
              </p>
            </div>
          </div>

          <label className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-900 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={hasMovedVaultFile}
              onChange={(e) => setHasMovedVaultFile(e.target.checked)}
              className="mt-1"
            />
            <span className="text-sm text-gray-700 dark:text-gray-300">
              {t('settings.changeLocationMovedConfirm')}
            </span>
          </label>

          {vaultLocationChangeAction.error && (
            <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
              {vaultLocationChangeAction.error}
            </div>
          )}
        </div>
      </Modal>
    </AppLayout>
  );
}
