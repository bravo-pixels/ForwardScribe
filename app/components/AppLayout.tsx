import { Link, useLocation, useNavigate } from 'react-router';
import { useSession } from '~/lib/session-context';
import { Fragment, useEffect, useState } from 'react';
import { isModalOpen, Modal } from './Modal';
import { Button } from './Button';
import { Input } from './Input';
import { PassphraseStrengthMeter } from './PassphraseStrengthMeter';
import { SearchWindow } from './SearchWindow';
import { StaleWriteModal } from './StaleWriteModal';
import { UnsavedChangesBanner } from './UnsavedChangesBanner';
import { VaultSyncWatcher } from './VaultSyncWatcher';
import { ThemeToggle } from './ThemeToggle';
import { findPassphraseProblem, MIN_PASSPHRASE_LENGTH } from '~/lib/passphrase';
import { useLanguage } from '~/lib/language-context';
import { useToast } from '~/lib/toast-context';
import { useShowSearchedEntry } from '~/lib/search-context';
import { VaultStaleError } from '~/lib/vault-storage';
import { Lock, AlertTriangle, Info, LayoutDashboard, Users, Key, CreditCard, FileText, Home as HomeIcon, Shield, KeyRound, Scale, DollarSign, AlertCircle, StickyNote, Package, BookOpen, Settings, Menu, X, Activity, Search } from 'lucide-react';

interface AppLayoutProps {
  children: React.ReactNode;
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

export function AppLayout({ children }: AppLayoutProps) {
  const { isLocked, lock, timeUntilAutoLock, plan, isEncrypted, addEncryption, resetPlan } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showEncryptionModal, setShowEncryptionModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isLocked || !plan) {
      navigate('/');
    }
  }, [isLocked, plan, navigate]);

  useShowSearchedEntry();

  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      // On a Mac, Ctrl+F and Ctrl+K move the cursor and delete text.
      const isShortcut = (IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.shiftKey && !e.altKey;
      if (!isShortcut || !['f', 'k'].includes(e.key.toLowerCase())) return;
      e.preventDefault();
      // Going to another page from a form would lose what's been typed in it.
      if (!isModalOpen()) setIsSearchOpen(true);
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const handleLock = () => {
    lock();
    navigate('/');
  };

  const navItems = [
    { path: '/dashboard', label: t('navigation.dashboard'), icon: LayoutDashboard },
    { path: '/contacts', label: t('navigation.contacts'), icon: Users },
    { path: '/access', label: t('navigation.access'), icon: Key },
    { path: '/accounts', label: t('navigation.accounts'), icon: CreditCard },
    { path: '/documents', label: t('navigation.documents'), icon: FileText },
    { path: '/home', label: t('navigation.home'), icon: HomeIcon },
    { path: '/physical-security', label: t('navigation.physicalSecurity'), icon: Shield },
    { path: '/security-recovery', label: t('navigation.securityRecovery'), icon: KeyRound },
    { path: '/will-testaments', label: t('navigation.willTestaments'), icon: Scale },
    { path: '/financial', label: t('navigation.financial'), icon: DollarSign },
    { path: '/emergency', label: t('navigation.emergency'), icon: AlertCircle },
    { path: '/notes', label: t('navigation.notes'), icon: StickyNote },
    { path: '/audit', label: t('navigation.audit'), icon: Activity },
    { path: '/export', label: t('navigation.export'), icon: Package },
    { path: '/help', label: t('navigation.help'), icon: BookOpen },
    { path: '/settings', label: t('navigation.settings'), icon: Settings },
  ];

  const minutesRemaining = Math.ceil(timeUntilAutoLock / 1000 / 60);
  const showWarning = timeUntilAutoLock < 60000;

  const handleAddEncryption = async () => {
    if (passphrase !== confirmPassphrase) {
      setError('Passphrases do not match');
      return;
    }

    const problem = findPassphraseProblem(passphrase);
    if (problem) {
      setError(t(`passphrase.${problem}`, { min: MIN_PASSPHRASE_LENGTH }));
      return;
    }

    setLoading(true);
    setError('');

    try {
      await addEncryption(passphrase);
      setShowEncryptionModal(false);
      setPassphrase('');
      setConfirmPassphrase('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add encryption');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPlan = async () => {
    try {
      await resetPlan();
      setShowResetModal(false);
      navigate('/');
    } catch (err) {
      setShowResetModal(false);
      // The stale-write modal explains this one.
      if (!(err instanceof VaultStaleError)) {
        showToast(`${t('settings.deleteFailure')} ${err instanceof Error ? err.message : ''}`.trim(), 'error');
      }
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <VaultSyncWatcher />
      <StaleWriteModal />
      <header className="bg-white dark:bg-gray-800 shadow-sm sticky top-0 z-20">
        <div className="px-4 sm:px-6 lg:px-8 py-3 sm:py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                onClick={() => setIsMobileMenuOpen(true)}
                className="lg:hidden p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 dark:text-gray-300 dark:hover:text-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                aria-label="Open menu"
              >
                <Menu className="w-6 h-6" />
              </button>
              <img
                src="/forwardscribe-without-text.png"
                alt="ForwardScribe"
                className="h-8 sm:h-10 w-auto flex-shrink-0"
              />
              <span className="text-lg sm:text-xl font-bold text-gray-900 dark:text-gray-100 truncate">ForwardScribe</span>
              {showWarning && (
                <span className="hidden sm:inline text-sm text-yellow-600 dark:text-yellow-400 font-medium whitespace-nowrap">
                  {t('navigation.autoLockWarning', { minutes: minutesRemaining })}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={() => setIsSearchOpen(true)}
                aria-label={t('search.title')}
                title={`${t('search.title')} (${IS_MAC ? '⌘F' : 'Ctrl+F'})`}
                className="px-3 py-2 sm:px-4 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors flex items-center gap-2"
              >
                <Search className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="hidden sm:inline">{t('search.title')}</span>
              </button>
              <button
                onClick={handleLock}
                className="px-3 py-2 sm:px-4 bg-gray-600 text-white rounded-lg hover:bg-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 transition-colors flex items-center gap-2"
              >
                <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="hidden sm:inline">{t('navigation.lock')}</span>
              </button>
              <ThemeToggle />
            </div>
          </div>
        </div>
        <UnsavedChangesBanner />
      </header>

      {!isEncrypted && plan?.preferences.showEncryptionWarning && (
        <div className="bg-yellow-50 dark:bg-yellow-950 border-b border-yellow-200 dark:border-yellow-800">
          <div className="px-4 sm:px-6 lg:px-8 py-2 sm:py-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
              <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
                <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 text-yellow-600 dark:text-yellow-400 mt-0.5 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-yellow-800 dark:text-yellow-300">
                    {t('settings.encryptionDisabled')}
                  </p>
                  <p className="text-xs text-yellow-700 dark:text-yellow-400 mt-1 hidden sm:block">
                    {t('settings.encryptionWarningBanner')}
                  </p>
                </div>
              </div>
              <Link
                to="/settings"
                className="bg-yellow-600 hover:bg-yellow-700 text-white text-sm px-4 py-2 rounded-lg transition-colors whitespace-nowrap text-center sm:text-left"
              >
                {t('settings.title')}
              </Link>
            </div>
          </div>
        </div>
      )}

      {plan?.title.includes('Demo') && (
        <div className="bg-blue-50 dark:bg-blue-950 border-b border-blue-200 dark:border-blue-800">
          <div className="px-4 sm:px-6 lg:px-8 py-2 sm:py-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
              <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
                <Info className="w-4 h-4 sm:w-5 sm:h-5 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-blue-800 dark:text-blue-300">
                    {t('demo.viewingDemoData')}
                  </p>
                  <p className="text-xs text-blue-700 dark:text-blue-400 mt-1 hidden sm:block">
                    {t('demo.sampleDataNotice')}
                  </p>
                </div>
              </div>
              <Button
                onClick={() => setShowResetModal(true)}
                className="bg-blue-600 hover:bg-blue-700 text-white text-sm px-4 py-2 whitespace-nowrap"
              >
                {t('demo.resetPlan')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {isMobileMenuOpen && (
        <>
          <div
            className="fixed inset-0 bg-black bg-opacity-50 z-30 lg:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <nav className="fixed top-0 left-0 bottom-0 w-64 bg-white dark:bg-gray-800 shadow-xl z-40 lg:hidden overflow-y-auto">
            <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <span className="font-semibold text-gray-900 dark:text-gray-100">{t('navigation.menu')}</span>
              <button
                onClick={() => setIsMobileMenuOpen(false)}
                className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 dark:text-gray-300 dark:hover:text-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ul className="p-4 space-y-1">
              {navItems.map((item) => {
                const isActive = location.pathname === item.path;
                const Icon = item.icon;
                return (
                  <Fragment key={item.path}>
                    <li key={item.path}>
                      <Link
                        to={item.path}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                          isActive
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 font-medium'
                            : 'text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-700'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                    {item.path === '/notes' && (
                      <li key="separator" className="py-2">
                        <div className="border-t border-gray-200 dark:border-gray-700" />
                      </li>
                    )}
                  </Fragment>
                );
              })}
            </ul>
          </nav>
        </>
      )}

      <div className="px-4 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8">
        <div className="flex gap-8">
          <nav className="hidden lg:block w-64 flex-shrink-0">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4 sticky top-24">
              <ul className="space-y-1">
                {navItems.map((item) => {
                  const isActive = location.pathname === item.path;
                  const Icon = item.icon;
                  return (
                    <Fragment key={item.path}>
                      <li key={item.path}>
                        <Link
                          to={item.path}
                          className={`flex items-center gap-3 px-4 py-2 rounded-lg transition-colors ${
                            isActive
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 font-medium'
                              : 'text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-700'
                          }`}
                        >
                          <Icon className="w-5 h-5" />
                          <span>{item.label}</span>
                        </Link>
                      </li>
                      {item.path === '/notes' && (
                        <li key="separator" className="py-2">
                          <div className="border-t border-gray-200 dark:border-gray-700" />
                        </li>
                      )}
                    </Fragment>
                  );
                })}
              </ul>
            </div>
          </nav>

          <main className="flex-1 min-w-0 w-full lg:w-auto">
            {children}
          </main>
        </div>
      </div>

      {isSearchOpen && <SearchWindow pages={navItems} onClose={() => setIsSearchOpen(false)} />}

      <Modal
        isOpen={showEncryptionModal}
        onClose={() => {
          setShowEncryptionModal(false);
          setPassphrase('');
          setConfirmPassphrase('');
          setError('');
        }}
        title={t('settings.addEncryptionModalTitle')}
      >
        <div className="space-y-4">
          <div className="p-4 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg text-sm text-blue-800 dark:text-blue-300">
            <p className="font-medium mb-2">{t('common.protectYourData')}</p>
            <p>
              {t('settings.addEncryptionModalDesc')}
            </p>
            <p className="mt-2 font-medium">
              {t('settings.passphraseWarning')}
            </p>
          </div>

          <div>
            <Input
              label={t('settings.enterPassphrase')}
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder={t('settings.passphraseHint')}
              revealable
            />
            <PassphraseStrengthMeter passphrase={passphrase} />
          </div>

          <Input
            label={t('settings.confirmPassphrase')}
            type="password"
            value={confirmPassphrase}
            onChange={(e) => setConfirmPassphrase(e.target.value)}
            placeholder={t('settings.passphraseHint')}
            revealable
          />

          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-400">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-4">
            <Button
              onClick={() => {
                setShowEncryptionModal(false);
                setPassphrase('');
                setConfirmPassphrase('');
                setError('');
              }}
              className="bg-gray-200 text-gray-700 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
              disabled={loading}
            >
              {t('settings.cancel')}
            </Button>
            <Button
              onClick={handleAddEncryption}
              disabled={loading || !passphrase || !confirmPassphrase}
            >
              {loading ? t('settings.addingEncryption') : t('settings.addEncryptionButton')}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showResetModal}
        onClose={() => setShowResetModal(false)}
        title={t('settings.resetPlanModalTitle')}
      >
        <div className="space-y-4">
          <div className="p-4 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-800 dark:text-red-300">
            <p className="font-medium mb-2">{t('settings.resetPlanWarning')}</p>
            <p>
              {t('settings.resetPlanDescription')}
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button
              onClick={() => setShowResetModal(false)}
              className="bg-gray-200 text-gray-700 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
            >
              {t('common.cancel')}
            </Button>
            <Button
              onClick={handleResetPlan}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {t('settings.resetPlanButton')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
