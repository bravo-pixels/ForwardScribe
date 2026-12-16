import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import type { Plan, Document, DocumentAttachment, SensitivityLevel } from '~/types';
import { createVaultKey, encryptPlanWithKey, decryptPlanWithKey, PBKDF2_ITERATIONS_CURRENT, type RawEncryptedData, type VaultKey } from './crypto';
import { saveEncryptedPlan, loadEncryptedPlan, savePlainPlan, loadPlainPlan, hasExistingPlan, clearAllData, getVaultDir, setVaultDir, isVaultUnchangedOnDisk, flushPendingVaultWrite, archiveVault, VaultStaleError } from './vault-storage';
import { generateDemoData } from './demo-data';

interface SessionContextType {
  plan: Plan | null;
  isLocked: boolean;
  vaultDirConfigured: boolean | null;
  isFirstRun: boolean | null;
  isEncrypted: boolean;
  refreshFirstRunStatus: () => Promise<void>;
  chooseVaultDir: (path: string) => Promise<void>;
  unlock: (passphrase?: string) => Promise<void>;
  lock: () => void;
  savePlan: (plan: Plan, auditAction?: string, auditDetails?: string, changes?: string[]) => Promise<void>;
  createNewPlan: (title: string, passphrase?: string) => Promise<void>;
  createDemoPlan: (passphrase?: string) => Promise<void>;
  addEncryption: (passphrase: string) => Promise<void>;
  changePassphrase: (currentPassphraseInput: string, newPassphrase: string) => Promise<void>;
  // PBKDF2 rounds the unlocked vault uses; null when locked or unencrypted.
  vaultIterations: number | null;
  upgradeVaultSecurity: () => Promise<void>;
  resetPlan: () => Promise<void>;
  error: string | null;
  clearError: () => void;
  timeUntilAutoLock: number;
  staleWriteBlocked: boolean;
  cancelStaleWrite: () => void;
  reloadVaultAfterStaleWrite: () => Promise<void>;
  vaultRefreshedAt: number | null;
  pdfReminderDismissed: boolean;
  dismissPdfReminder: () => void;
}

const SessionContext = createContext<SessionContextType | null>(null);

const DEFAULT_AUTO_LOCK_MINUTES = 10;
const COUNTDOWN_START = 60 * 1000;
const ACTIVITY_CHANNEL_NAME = 'forwardscribe-activity';

let currentPassphrase: string | null = null;
// The key every save encrypts with, derived once from the passphrase. It carries the
// salt and PBKDF2 round count of the vault on disk as last read or written, so a save
// never lowers what another device upgraded it to. New keys (a new binder, demo data,
// adding encryption) start at the current count.
let currentKey: VaultKey | null = null;

// Derives the key for a vault read from disk and opens it with that key.
async function openVault(data: RawEncryptedData, passphrase: string): Promise<{ plan: Plan; vaultKey: VaultKey }> {
  const vaultKey = await createVaultKey(passphrase, data.iterations, data.salt);
  return { plan: await decryptPlanWithKey(data, vaultKey.key), vaultKey };
}
let activityChannel: BroadcastChannel | null = null;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Re-applies an edit made against `base` on top of `latest`. Screens build the next
// binder by copying the one they were rendered with, so a second Save made before the
// first finished would otherwise carry the old copy and undo the first edit. Unchanged
// parts keep their identity when copied, so whatever differs from `base` is the edit;
// objects are merged key by key, and arrays and values replace what's in `latest`.
export function rebaseEdit(base: unknown, updated: unknown, latest: unknown): unknown {
  if (updated === base) return latest;
  if (latest === base) return updated;
  if (!isPlainObject(base) || !isPlainObject(updated) || !isPlainObject(latest)) return updated;

  const result: Record<string, unknown> = { ...latest };
  for (const key of new Set([...Object.keys(base), ...Object.keys(updated)])) {
    if (!(key in updated)) {
      delete result[key];
    } else if (updated[key] !== base[key]) {
      result[key] = rebaseEdit(base[key], updated[key], latest[key]);
    }
  }
  return result;
}

export function createEmptyPlan(title: string, isEncrypted: boolean): Plan {
  return {
    id: crypto.randomUUID(),
    title,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isEncrypted,
    preferences: {
      showEncryptionWarning: true,
      autoLockMinutes: 10,
    },
    contacts: [],
    notificationPlan: {
      orderedContactIds: [],
      socialMediaDrafts: [],
      privateMessageDraft: '',
    },
    access: {
      primaryEmails: [],
      passwordManagerNotes: '',
      passwordManagerNotesSensitivity: 'normal',
      twoFANotes: '',
      twoFANotesSensitivity: 'normal',
      devices: [],
      networkInfrastructure: [],
      iotDevices: [],
    },
    accounts: {
      subscriptions: [],
      cloudServices: [],
      domains: [],
      hosting: [],
      socialMedia: [],
    },
    documents: [],
    physicalSecurity: {
      safes: [],
      cabinets: [],
      securitySystems: [],
      keys: [],
    },
    emergency: {
      meetingLocations: [],
      utilityShutoffNotes: '',
      utilityShutoffNotesSensitivity: 'normal',
      emergencyContacts: [],
      grabList: [],
      generalNotes: '',
      generalNotesSensitivity: 'normal',
    },
    securityRecovery: {
      securityQuestions: [],
      backupCodesSensitivity: 'normal',
      recoveryNotesSensitivity: 'normal',
    },
    willTestaments: {
      sensitivity: 'normal',
      willLocation: '',
      trustLocation: '',
      executor: '',
      executorContact: '',
      attorney: '',
      attorneyContact: '',
      accountant: '',
      accountantContact: '',
      estateContacts: [],
      assets: [],
      funeralPreferences: '',
      funeralPreferencesSensitivity: 'normal',
      specialInstructions: '',
      specialInstructionsSensitivity: 'normal',
      generalNotes: '',
      generalNotesSensitivity: 'normal',
    },
    financial: {
      bankAccounts: [],
      investments: [],
      retirementAccounts: [],
      insurancePolicies: [],
      loansDebts: [],
      creditCards: [],
      safeDepositBoxes: [],
      financialAdvisors: [],
      accountants: [],
      residualIncome: [],
      cryptocurrency: [],
      taxDocuments: [],
    },
    notes: [],
    home: [],
    auditLogs: [],
  };
}

// One-time upgrade for vaults saved during Phase 10 Part B development, when
// Document briefly had a single `attachment` field before it was broadened to an
// `attachments` array (per human direction, after testing showed multiple files were
// needed). Never shipped as a released schema, but real local test data already used
// it, so recover it here rather than leaving it silently orphaned under the old key.
export function migrateLegacyDocumentAttachment(doc: Document): Document {
  const legacy = (doc as unknown as { attachment?: DocumentAttachment }).attachment;
  if (!legacy) return doc;
  const { attachment: _legacy, ...rest } = doc as unknown as { attachment?: DocumentAttachment } & Document;
  return { ...rest, attachments: [...(doc.attachments ?? []), legacy] };
}

// Backfills a missing per-entry `sensitivity` as 'normal' (included in PDF export by
// default). Entries created before this field existed on their type must resolve
// identically to an explicit "include" — never leave it undefined, which would silently
// exclude the entry from both the PDF filter and any UI grouping that compares against
// 'normal'/'high' by strict equality (the exact bug this guards against, found in
// Document's own pre-existing filtering logic during the pre-launch review).
export function withDefaultSensitivity<T extends { sensitivity?: SensitivityLevel }>(item: T): T & { sensitivity: SensitivityLevel } {
  return { ...item, sensitivity: item.sensitivity ?? 'normal' };
}

export function ensurePlanStructure(plan: Plan): Plan {
  const defaults = createEmptyPlan(plan.title || 'My Plan', plan.isEncrypted || false);

  return {
    ...defaults,
    ...plan,
    preferences: {
      ...defaults.preferences,
      ...plan.preferences,
    },
    contacts: (plan.contacts || defaults.contacts).map(withDefaultSensitivity),
    notificationPlan: {
      ...defaults.notificationPlan,
      ...plan.notificationPlan,
    },
    access: {
      ...defaults.access,
      ...plan.access,
      primaryEmails: (plan.access?.primaryEmails || defaults.access.primaryEmails).map(withDefaultSensitivity),
      devices: (plan.access?.devices || defaults.access.devices).map(withDefaultSensitivity),
      networkInfrastructure: (plan.access?.networkInfrastructure || defaults.access.networkInfrastructure).map(withDefaultSensitivity),
      iotDevices: (plan.access?.iotDevices || defaults.access.iotDevices).map(withDefaultSensitivity),
      // Explicit `?? 'normal'` rather than relying on the spread above: the spread only
      // resolves an absent key, not an explicit `null` — see withDefaultSensitivity's
      // own comment for why "nothing currently produces this state" isn't a guarantee
      // worth relying on.
      passwordManagerNotesSensitivity: plan.access?.passwordManagerNotesSensitivity ?? 'normal',
      twoFANotesSensitivity: plan.access?.twoFANotesSensitivity ?? 'normal',
    },
    accounts: {
      ...defaults.accounts,
      ...plan.accounts,
      subscriptions: (plan.accounts?.subscriptions || defaults.accounts.subscriptions).map(withDefaultSensitivity),
      cloudServices: (plan.accounts?.cloudServices || defaults.accounts.cloudServices).map(withDefaultSensitivity),
      domains: (plan.accounts?.domains || defaults.accounts.domains).map(withDefaultSensitivity),
      hosting: (plan.accounts?.hosting || defaults.accounts.hosting).map(withDefaultSensitivity),
      socialMedia: (plan.accounts?.socialMedia || defaults.accounts.socialMedia).map(withDefaultSensitivity),
    },
    documents: (plan.documents || defaults.documents).map(migrateLegacyDocumentAttachment).map(withDefaultSensitivity),
    physicalSecurity: {
      ...defaults.physicalSecurity,
      ...plan.physicalSecurity,
      safes: (plan.physicalSecurity?.safes || defaults.physicalSecurity.safes).map(withDefaultSensitivity),
      cabinets: (plan.physicalSecurity?.cabinets || defaults.physicalSecurity.cabinets).map(withDefaultSensitivity),
      securitySystems: (plan.physicalSecurity?.securitySystems || defaults.physicalSecurity.securitySystems).map(withDefaultSensitivity),
      keys: (plan.physicalSecurity?.keys || defaults.physicalSecurity.keys || []).map(withDefaultSensitivity),
    },
    emergency: {
      ...defaults.emergency,
      ...plan.emergency,
      meetingLocations: (plan.emergency?.meetingLocations || defaults.emergency.meetingLocations).map(withDefaultSensitivity),
      emergencyContacts: (plan.emergency?.emergencyContacts || defaults.emergency.emergencyContacts).map(withDefaultSensitivity),
      grabList: (plan.emergency?.grabList || defaults.emergency.grabList).map(withDefaultSensitivity),
      utilityShutoffNotesSensitivity: plan.emergency?.utilityShutoffNotesSensitivity ?? 'normal',
      generalNotesSensitivity: plan.emergency?.generalNotesSensitivity ?? 'normal',
    },
    securityRecovery: {
      ...defaults.securityRecovery,
      ...plan.securityRecovery,
      securityQuestions: (plan.securityRecovery?.securityQuestions || defaults.securityRecovery.securityQuestions).map(withDefaultSensitivity),
      backupCodesSensitivity: plan.securityRecovery?.backupCodesSensitivity ?? 'normal',
      recoveryNotesSensitivity: plan.securityRecovery?.recoveryNotesSensitivity ?? 'normal',
    },
    willTestaments: {
      ...defaults.willTestaments,
      ...plan.willTestaments,
      estateContacts: (plan.willTestaments?.estateContacts || defaults.willTestaments.estateContacts).map(withDefaultSensitivity),
      assets: (plan.willTestaments?.assets || defaults.willTestaments.assets).map(withDefaultSensitivity),
      funeralPreferencesSensitivity: plan.willTestaments?.funeralPreferencesSensitivity ?? 'normal',
      specialInstructionsSensitivity: plan.willTestaments?.specialInstructionsSensitivity ?? 'normal',
      generalNotesSensitivity: plan.willTestaments?.generalNotesSensitivity ?? 'normal',
    },
    financial: {
      ...defaults.financial,
      ...plan.financial,
      bankAccounts: (plan.financial?.bankAccounts || defaults.financial.bankAccounts).map(withDefaultSensitivity),
      investments: (plan.financial?.investments || defaults.financial.investments).map(withDefaultSensitivity),
      retirementAccounts: (plan.financial?.retirementAccounts || defaults.financial.retirementAccounts).map(withDefaultSensitivity),
      insurancePolicies: (plan.financial?.insurancePolicies || defaults.financial.insurancePolicies).map(withDefaultSensitivity),
      loansDebts: (plan.financial?.loansDebts || defaults.financial.loansDebts).map(withDefaultSensitivity),
      creditCards: (plan.financial?.creditCards || defaults.financial.creditCards).map(withDefaultSensitivity),
      safeDepositBoxes: (plan.financial?.safeDepositBoxes || defaults.financial.safeDepositBoxes).map(withDefaultSensitivity),
      financialAdvisors: (plan.financial?.financialAdvisors || defaults.financial.financialAdvisors).map(withDefaultSensitivity),
      accountants: (plan.financial?.accountants || defaults.financial.accountants).map(withDefaultSensitivity),
      residualIncome: (plan.financial?.residualIncome || defaults.financial.residualIncome).map(withDefaultSensitivity),
      cryptocurrency: (plan.financial?.cryptocurrency || defaults.financial.cryptocurrency).map(withDefaultSensitivity),
      taxDocuments: (plan.financial?.taxDocuments || defaults.financial.taxDocuments).map(withDefaultSensitivity),
    },
    notes: (plan.notes || defaults.notes).map(withDefaultSensitivity),
    home: (plan.home || defaults.home).map(withDefaultSensitivity),
    auditLogs: plan.auditLogs || defaults.auditLogs,
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [vaultIterations, setVaultIterations] = useState<number | null>(null);
  const [isLocked, setIsLocked] = useState(true);
  const [vaultDirConfigured, setVaultDirConfigured] = useState<boolean | null>(null);
  const [isFirstRun, setIsFirstRun] = useState<boolean | null>(null);
  const [isEncrypted, setIsEncrypted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastActivity, setLastActivity] = useState(Date.now());
  const [timeUntilAutoLock, setTimeUntilAutoLock] = useState(DEFAULT_AUTO_LOCK_MINUTES * 60 * 1000);
  const [staleWriteBlocked, setStaleWriteBlocked] = useState(false);
  const [vaultRefreshedAt, setVaultRefreshedAt] = useState<number | null>(null);
  const [pdfReminderDismissed, setPdfReminderDismissed] = useState(false);

  const isLockedRef = useRef(isLocked);
  // Saves run one at a time, in the order they were made. pendingPlanRef is the binder
  // as it will be once every save started so far has finished.
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const pendingPlanRef = useRef<Plan | null>(null);
  useEffect(() => { isLockedRef.current = isLocked; }, [isLocked]);
  const isEncryptedRef = useRef(isEncrypted);
  useEffect(() => { isEncryptedRef.current = isEncrypted; }, [isEncrypted]);

  // Deliberately runs once (empty deps), not on every vaultDirConfigured change:
  // checkVaultDir() itself calls setVaultDirConfigured, and depending on that state
  // here would re-trigger this effect on its own write, re-reading settings.json
  // every time. A local `resolved` flag (not the shared state) gates the timeout
  // fallback so it doesn't fire after checkVaultDir has already settled.
  useEffect(() => {
    let resolved = false;
    checkVaultDir().finally(() => { resolved = true; });

    const timeout = setTimeout(() => {
      if (!resolved) {
        console.warn('checkVaultDir timeout - showing vault picker');
        setVaultDirConfigured(false);
      }
    }, 5000);

    return () => clearTimeout(timeout);
  }, []);

  // Same reasoning as above: must not depend on isFirstRun, since checkFirstRun()
  // sets it. Depending on it caused this effect to re-fire immediately after
  // createNewPlan() flipped isFirstRun to false, re-reading the vault file before
  // the just-scheduled (debounced) write had landed on disk — the stale "no vault
  // yet" read then stomped isEncrypted back to false right after encryption was
  // enabled, out from under the just-set isEncrypted: true.
  useEffect(() => {
    if (vaultDirConfigured !== true) return;

    let resolved = false;
    checkFirstRun().finally(() => { resolved = true; });

    const timeout = setTimeout(() => {
      if (!resolved) {
        console.warn('checkFirstRun timeout - defaulting to first run');
        setIsFirstRun(true);
        setIsEncrypted(false);
      }
    }, 5000);

    return () => clearTimeout(timeout);
  }, [vaultDirConfigured]);

  const checkVaultDir = async () => {
    try {
      const dir = await getVaultDir();
      setVaultDirConfigured(!!dir);
    } catch (error) {
      console.error('Failed to check vault directory:', error);
      setVaultDirConfigured(false);
    }
  };

  const chooseVaultDir = async (path: string) => {
    await setVaultDir(path);
    setVaultDirConfigured(true);
  };

  // Also exposed as refreshFirstRunStatus: this only runs automatically once, when
  // vaultDirConfigured first flips true. If that moment lands on a directory with an
  // unresolved sync conflict, ConflictGate blocks the UI before this result is ever
  // shown - but the result itself (computed from the not-yet-resolved vault.enc) goes
  // stale the instant the conflict is resolved and a real vault.enc appears. ConflictGate
  // calls the exposed version after resolving to force a fresh read.
  const checkFirstRun = async () => {
    try {
      const { exists, isEncrypted: encrypted } = await hasExistingPlan();
      setIsFirstRun(!exists);
      setIsEncrypted(encrypted);
    } catch (error) {
      console.error('Failed to check for existing plan:', error);
      setIsFirstRun(true);
      setIsEncrypted(false);
    }
  };

  // Re-reads the vault from disk when its mtime has moved since our last read/write,
  // i.e. another device wrote it via the sync provider. No-op if locked (nothing to
  // refresh into) or if the mtime hasn't actually changed.
  const refreshVaultFromDiskIfChanged = useCallback(async () => {
    if (isLockedRef.current) return;
    try {
      const unchanged = await isVaultUnchangedOnDisk();
      if (unchanged) return;

      if (isEncryptedRef.current) {
        if (!currentPassphrase) return;
        const encryptedData = await loadEncryptedPlan();
        if (!encryptedData) return;
        const opened = await openVault(encryptedData, currentPassphrase);
        currentKey = opened.vaultKey;
        setVaultIterations(opened.vaultKey.iterations);
        setPlan(ensurePlanStructure(opened.plan));
      } else {
        const plainPlan = await loadPlainPlan();
        if (!plainPlan) return;
        setPlan(ensurePlanStructure(plainPlan));
      }
      setVaultRefreshedAt(Date.now());
    } catch (err) {
      console.error('Failed to refresh vault after external change:', err);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;

    let unlisten: (() => void) | undefined;
    let cancelled = false;

    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        if (cancelled) return;
        return getCurrentWindow().onFocusChanged(({ payload: focused }) => {
          if (focused) refreshVaultFromDiskIfChanged();
        });
      })
      .then((fn) => {
        if (cancelled) {
          fn?.();
        } else {
          unlisten = fn;
        }
      })
      .catch((err) => {
        console.error('Failed to register vault focus-refresh handler:', err);
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [refreshVaultFromDiskIfChanged]);

  const cancelStaleWrite = () => setStaleWriteBlocked(false);

  const reloadVaultAfterStaleWrite = async () => {
    setStaleWriteBlocked(false);
    await refreshVaultFromDiskIfChanged();
  };

  const resetActivity = useCallback(() => {
    const now = Date.now();
    setLastActivity(now);

    if (activityChannel) {
      try {
        activityChannel.postMessage({ type: 'activity', timestamp: now });
      } catch (error) {
        console.error('Failed to broadcast activity:', error);
      }
    }
  }, []);

  useEffect(() => {
    if (!isLocked && typeof BroadcastChannel !== 'undefined') {
      try {
        activityChannel = new BroadcastChannel(ACTIVITY_CHANNEL_NAME);

        activityChannel.onmessage = (event) => {
          if (event.data.type === 'activity' && event.data.timestamp) {
            setLastActivity(event.data.timestamp);
          }
        };

        return () => {
          if (activityChannel) {
            activityChannel.close();
            activityChannel = null;
          }
        };
      } catch (error) {
        console.error('Failed to initialize BroadcastChannel:', error);
      }
    }
  }, [isLocked]);

  useEffect(() => {
    if (!isLocked) {
      const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
      events.forEach(event => window.addEventListener(event, resetActivity));
      return () => {
        events.forEach(event => window.removeEventListener(event, resetActivity));
      };
    }
  }, [isLocked, resetActivity]);

  const autoLockTimeoutMs = (plan?.preferences.autoLockMinutes ?? DEFAULT_AUTO_LOCK_MINUTES) * 60 * 1000;

  useEffect(() => {
    if (!isLocked) {
      const interval = setInterval(() => {
        const elapsed = Date.now() - lastActivity;
        const remaining = autoLockTimeoutMs - elapsed;

        if (remaining <= 0) {
          lock();
        } else {
          setTimeUntilAutoLock(remaining);
        }
      }, 1000);

      return () => clearInterval(interval);
    }
  }, [isLocked, lastActivity, autoLockTimeoutMs]);

  const rememberKey = (vaultKey: VaultKey | null) => {
    currentKey = vaultKey;
    setVaultIterations(vaultKey?.iterations ?? null);
  };

  const unlock = async (passphrase?: string) => {
    try {
      setError(null);

      if (isEncrypted) {
        if (!passphrase) {
          throw new Error('Passphrase required for encrypted plan');
        }
        const encryptedData = await loadEncryptedPlan();
        if (!encryptedData) {
          throw new Error('No saved plan found');
        }
        const opened = await openVault(encryptedData, passphrase);
        const normalizedPlan = ensurePlanStructure(opened.plan);
        currentPassphrase = passphrase;
        rememberKey(opened.vaultKey);
        setPlan(normalizedPlan);
      } else {
        const plainPlan = await loadPlainPlan();
        if (!plainPlan) {
          throw new Error('No saved plan found');
        }
        const normalizedPlan = ensurePlanStructure(plainPlan);
        currentPassphrase = null;
        rememberKey(null);
        setPlan(normalizedPlan);
      }

      setIsLocked(false);
      setLastActivity(Date.now());
      
      // We can't easily save the plan here without re-encrypting, so we'll just log this unlock event
      // if we have a plan in state, but wait, we need to save the plan with the new audit log.
      // Easiest is to push to the newly loaded plan, then save it immediately.
      // But we can avoid doing the side-effect here and instead log on the first action, OR
      // we can do a background save. Let's do a background save if it's safe.
      setPlan(prev => {
        if (!prev) return prev;
        const newPlan = { ...prev };
        newPlan.auditLogs = [...(newPlan.auditLogs || []), {
          id: crypto.randomUUID(),
          action: 'unlock',
          details: 'Plan unlocked and accessed',
          timestamp: new Date().toISOString()
        }];
        
        // Background save to persist the unlock event
        (async () => {
          try {
            if (newPlan.isEncrypted && currentKey) {
              const encryptedData = await encryptPlanWithKey(newPlan, currentKey);
              await saveEncryptedPlan(encryptedData);
            } else if (!newPlan.isEncrypted) {
              await savePlainPlan(newPlan);
            }
          } catch (e) {
            console.error('Failed to log unlock event', e);
          }
        })();
        
        return newPlan;
      });

    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unlock');
      throw err;
    }
  };

  const lock = () => {
    // Mirrors the window-close flush (vault-storage.ts's onCloseRequested handler):
    // without this, a debounced write (500ms) still pending when the user locks
    // right after an edit would never land, silently losing that edit.
    flushPendingVaultWrite().catch((err) => {
      console.error('Failed to flush pending write before locking:', err);
    });
    currentPassphrase = null;
    rememberKey(null);
    setPlan(null);
    setIsLocked(true);
    setTimeUntilAutoLock(autoLockTimeoutMs);
    setPdfReminderDismissed(false);
  };

  const dismissPdfReminder = () => setPdfReminderDismissed(true);

  const savePlan = (edit: Plan, auditAction?: string, auditDetails?: string, changes?: string[]): Promise<void> => {
    // `plan` is the binder this render handed to the caller, so it's what `edit` was
    // copied from.
    const latest = pendingPlanRef.current ?? plan;
    const updatedPlan: Plan = { ...(plan && latest ? (rebaseEdit(plan, edit, latest) as Plan) : edit) };

    // Stamped here rather than once the write starts, so a save made right after this
    // one builds on this audit entry instead of dropping it.
    updatedPlan.updatedAt = new Date().toISOString();

    if (auditAction && auditDetails) {
      updatedPlan.auditLogs = [...(updatedPlan.auditLogs || []), {
        id: crypto.randomUUID(),
        action: auditAction,
        details: auditDetails,
        changes: changes,
        timestamp: new Date().toISOString()
      }];
    }

    const retention = updatedPlan.preferences?.auditLogRetention || 'all';
    if (retention !== 'all' && updatedPlan.auditLogs && updatedPlan.auditLogs.length > 0) {
      const sortedLogs = [...updatedPlan.auditLogs].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );

      if (retention === '1000') {
        updatedPlan.auditLogs = sortedLogs.slice(0, 1000).reverse(); // keeping chronological order where latest is last
      } else if (retention === '30d' || retention === '90d') {
        const days = retention === '30d' ? 30 : 90;
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - days);
        updatedPlan.auditLogs = sortedLogs.filter(
          log => new Date(log.timestamp) >= cutoff
        ).reverse();
      }
    }

    pendingPlanRef.current = updatedPlan;

    const run = saveQueueRef.current.then(() => writePlan(updatedPlan));
    saveQueueRef.current = run.catch(() => {}).then(() => {
      if (pendingPlanRef.current === updatedPlan) pendingPlanRef.current = null;
    });
    return run;
  };

  const writePlan = async (updatedPlan: Plan) => {
    try {
      setError(null);

      const unchanged = await isVaultUnchangedOnDisk();
      if (!unchanged) {
        setStaleWriteBlocked(true);
        throw new VaultStaleError();
      }

      if (updatedPlan.isEncrypted) {
        if (!currentKey) {
          throw new Error('No passphrase available');
        }
        const encryptedData = await encryptPlanWithKey(updatedPlan, currentKey);
        await saveEncryptedPlan(encryptedData);
      } else {
        await savePlainPlan(updatedPlan);
      }

      setPlan(updatedPlan);
      resetActivity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save plan');
      throw err;
    }
  };

    const createNewPlan = async (title: string, passphrase?: string) => {
    try {
      setError(null);
      const encrypted = !!passphrase;
      let newPlan = createEmptyPlan(title, encrypted);

      newPlan.auditLogs = [{
        id: crypto.randomUUID(),
        action: 'system_create',
        details: 'New plan created',
        timestamp: new Date().toISOString()
      }];

      if (encrypted && passphrase) {
        const vaultKey = await createVaultKey(passphrase, PBKDF2_ITERATIONS_CURRENT);
        await saveEncryptedPlan(await encryptPlanWithKey(newPlan, vaultKey));
        currentPassphrase = passphrase;
        rememberKey(vaultKey);
      } else {
        await savePlainPlan(newPlan);
        currentPassphrase = null;
        rememberKey(null);
      }

      setPlan(newPlan);
      setIsLocked(false);
      setIsFirstRun(false);
      setIsEncrypted(encrypted);
      setLastActivity(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create plan');
      throw err;
    }
  };

  const createDemoPlan = async (passphrase?: string) => {
    try {
      setError(null);
      const encrypted = !!passphrase;
      // Routed through ensurePlanStructure (unlike createNewPlan, which starts every
      // array empty and has nothing to backfill) because demo data populates real
      // entries — without this, every entry's sensitivity stays undefined until the
      // next unlock cycle happens to normalize it.
      const demoPlan = ensurePlanStructure(generateDemoData());
      demoPlan.isEncrypted = encrypted;

      demoPlan.auditLogs = [{
        id: crypto.randomUUID(),
        action: 'system_demo',
        details: 'Demo plan populated',
        timestamp: new Date().toISOString()
      }];

      if (encrypted && passphrase) {
        const vaultKey = await createVaultKey(passphrase, PBKDF2_ITERATIONS_CURRENT);
        await saveEncryptedPlan(await encryptPlanWithKey(demoPlan, vaultKey));
        currentPassphrase = passphrase;
        rememberKey(vaultKey);
      } else {
        await savePlainPlan(demoPlan);
        currentPassphrase = null;
        rememberKey(null);
      }

      setPlan(demoPlan);
      setIsLocked(false);
      setIsFirstRun(false);
      setIsEncrypted(encrypted);
      setLastActivity(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create demo plan');
      throw err;
    }
  };

  const addEncryption = async (passphrase: string) => {
    try {
      setError(null);
      if (!plan) {
        throw new Error('No plan loaded');
      }
      if (plan.isEncrypted) {
        throw new Error('Plan is already encrypted');
      }

      const updatedPlan = { ...plan, isEncrypted: true };
      
      updatedPlan.auditLogs = [...(updatedPlan.auditLogs || []), {
        id: crypto.randomUUID(),
        action: 'system_encrypt',
        details: 'Encryption enabled on the plan',
        timestamp: new Date().toISOString()
      }];

      const vaultKey = await createVaultKey(passphrase, PBKDF2_ITERATIONS_CURRENT);
      await saveEncryptedPlan(await encryptPlanWithKey(updatedPlan, vaultKey));

      currentPassphrase = passphrase;
      rememberKey(vaultKey);
      setPlan(updatedPlan);
      setIsEncrypted(true);
      resetActivity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add encryption');
      throw err;
    }
  };

  const changePassphrase = async (currentPassphraseInput: string, newPassphrase: string) => {
    try {
      setError(null);
      if (!plan) {
        throw new Error('No plan loaded');
      }
      if (!plan.isEncrypted) {
        throw new Error('Plan is not encrypted');
      }
      if (!currentPassphrase || !currentKey || currentPassphraseInput !== currentPassphrase) {
        throw new Error('Current passphrase is incorrect');
      }

      const updatedPlan = { ...plan };

      updatedPlan.auditLogs = [...(updatedPlan.auditLogs || []), {
        id: crypto.randomUUID(),
        action: 'system_change_passphrase',
        details: 'Passphrase changed',
        timestamp: new Date().toISOString(),
      }];

      const vaultKey = await createVaultKey(newPassphrase, currentKey.iterations);
      await saveEncryptedPlan(await encryptPlanWithKey(updatedPlan, vaultKey));

      currentPassphrase = newPassphrase;
      rememberKey(vaultKey);
      setPlan(updatedPlan);
      resetActivity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change passphrase');
      throw err;
    }
  };

  // Re-encrypts the vault at the current PBKDF2 count. Opt-in, from Settings, because
  // versions before 1.3.0 can't open the result. The vault as it was is copied into
  // rejected/ first, and nothing is written if that copy fails.
  const upgradeVaultSecurity = async () => {
    try {
      setError(null);
      if (!plan || !plan.isEncrypted || !currentPassphrase || !currentKey) {
        throw new Error('Unlock an encrypted vault first');
      }
      if (currentKey.iterations >= PBKDF2_ITERATIONS_CURRENT) return;

      await archiveVault();

      const updatedPlan = { ...plan };
      updatedPlan.auditLogs = [...(updatedPlan.auditLogs || []), {
        id: crypto.randomUUID(),
        action: 'system_encrypt',
        details: `Vault security upgraded to ${PBKDF2_ITERATIONS_CURRENT.toLocaleString('en-US')} key-derivation rounds`,
        timestamp: new Date().toISOString(),
      }];

      const vaultKey = await createVaultKey(currentPassphrase, PBKDF2_ITERATIONS_CURRENT);
      await saveEncryptedPlan(await encryptPlanWithKey(updatedPlan, vaultKey));
      if (!(await flushPendingVaultWrite())) {
        throw new Error('The upgraded vault could not be saved');
      }

      rememberKey(vaultKey);
      setPlan(updatedPlan);
      resetActivity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upgrade vault security');
      throw err;
    }
  };

  const resetPlan = async () => {
    try {
      await clearAllData();
      currentPassphrase = null;
      rememberKey(null);
      setPlan(null);
      setIsLocked(true);
      setIsFirstRun(true);
      setIsEncrypted(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset plan');
      throw err;
    }
  };

  const clearError = () => setError(null);

  return (
    <SessionContext.Provider
      value={{
        plan,
        isLocked,
        vaultDirConfigured,
        isFirstRun,
        isEncrypted,
        refreshFirstRunStatus: checkFirstRun,
        chooseVaultDir,
        unlock,
        lock,
        savePlan,
        createNewPlan,
        createDemoPlan,
        addEncryption,
        changePassphrase,
        vaultIterations,
        upgradeVaultSecurity,
        resetPlan,
        error,
        clearError,
        timeUntilAutoLock,
        staleWriteBlocked,
        cancelStaleWrite,
        reloadVaultAfterStaleWrite,
        vaultRefreshedAt,
        pdfReminderDismissed,
        dismissPdfReminder,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('useSession must be used within a SessionProvider');
  }
  return context;
}
