import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import type { Plan, AuditLog, Document, DocumentAttachment, SensitivityLevel } from '~/types';
import { createVaultKey, encryptPlanWithKey, decryptPlanWithKey, PBKDF2_ITERATIONS_CURRENT, type VaultKey } from './crypto';
import { saveEncryptedPlan, savePlainPlan, loadVault, createEncryptedVault, createPlainVault, hasExistingPlan, clearAllData, getVaultDir, setVaultDir, archiveVault, resolveConflict, queueVaultTask, getRememberedEncryption, rememberEncryption, VAULT_FILENAME, UnsavedChangesError, UnsupportedVaultFormatError, VaultReadError, VaultStaleError, type LoadedVault, type VaultReadProblem, type VaultVersion } from './vault-storage';
import { composePassphrase, isSamePassphrase, tryPassphraseForms } from './passphrase';
import { generateDemoData } from './demo-data';

export type StaleWrite = 'changed' | 'missing';
export type LockReason = 'cannot-open' | 'newer-version' | 'encryption-added' | 'encryption-removed';

interface SaveOptions {
  // False for a change that should be dropped if it can't be written, such as a restore.
  keepIfNotSaved?: boolean;
}

interface SessionContextType {
  plan: Plan | null;
  isLocked: boolean;
  vaultDirConfigured: boolean | null;
  isFirstRun: boolean | null;
  isEncrypted: boolean;
  // Set when the vault couldn't be read; isFirstRun is null while it is.
  vaultReadProblem: VaultReadProblem | null;
  refreshFirstRunStatus: () => Promise<void>;
  chooseVaultDir: (path: string) => Promise<void>;
  unlock: (passphrase?: string) => Promise<void>;
  lock: () => void;
  savePlan: (plan: Plan, auditAction?: string, auditDetails?: string, changes?: string[], options?: SaveOptions) => Promise<void>;
  // Unlocked: the open binder has edits that aren't on disk. Locked: such edits are being
  // held for the next unlock.
  hasUnsavedChanges: boolean;
  retrySave: () => Promise<void>;
  discardHeldChanges: () => Promise<void>;
  createNewPlan: (title: string, passphrase?: string) => Promise<void>;
  createDemoPlan: (passphrase?: string) => Promise<void>;
  addEncryption: (passphrase: string) => Promise<void>;
  changePassphrase: (currentPassphraseInput: string, newPassphrase: string) => Promise<void>;
  // Whether this is the passphrase of the open binder. Always false if it isn't encrypted.
  isCurrentPassphrase: (passphrase: string) => boolean;
  // PBKDF2 rounds the unlocked vault uses; null when locked or unencrypted.
  vaultIterations: number | null;
  upgradeVaultSecurity: () => Promise<void>;
  resetPlan: () => Promise<void>;
  error: string | null;
  clearError: () => void;
  timeUntilAutoLock: number;
  // Set when a save was refused because the vault on disk isn't the one that was opened.
  staleWrite: StaleWrite | null;
  // Why the session locked by itself, for the start screen. Null after an ordinary lock.
  lockReason: LockReason | null;
  cancelStaleWrite: () => void;
  reloadVaultAfterStaleWrite: () => Promise<void>;
  vaultRefreshedAt: number | null;
  // Settles a sync conflict and brings the open binder into line with the version kept.
  // Resolves to false, with nothing changed, if the user won't give up unsaved edits for it.
  resolveVaultConflict: (keep: string, reject: string[], confirmDiscard: () => Promise<boolean>) => Promise<boolean>;
  // Finishes saving before the window closes. Resolves to whether it may close. If there are
  // edits that still can't be written, confirmLoss is given the reason and decides.
  prepareToClose: (confirmLoss: (reason: string) => Promise<boolean>) => Promise<boolean>;
  pdfReminderDismissed: boolean;
  dismissPdfReminder: () => void;
}

const SessionContext = createContext<SessionContextType | null>(null);

const DEFAULT_AUTO_LOCK_MINUTES = 10;
const SLOW_READ_MS = 5000;
const COUNTDOWN_START = 60 * 1000;
const ACTIVITY_CHANNEL_NAME = 'forwardscribe-activity';

// The binder open in this session and what it takes to save it. Locking drops the session's
// reference; a save already in the queue keeps its own, so it can still finish. Opening the
// vault again makes a new one. Only queued tasks may change one (see queueVaultTask).
interface OpenVault {
  // The contents of vault.enc that `plan` was opened from or last saved as.
  version: VaultVersion;
  plan: Plan;
  // The key every save encrypts with, derived once from the passphrase, or null if the vault
  // isn't encrypted. It carries the salt and PBKDF2 round count of the vault on disk as last
  // read or written, so a save never lowers what another device upgraded it to. New keys (a
  // new binder, demo data, adding encryption) start at the current count.
  key: VaultKey | null;
  passphrase: string | null;
  // `plan` has edits that couldn't be written. Cleared by the next write that works.
  unsaved: boolean;
  // The log entry for this unlock, already in `plan`, until a write has put it on disk. Just
  // opening the binder must not change the vault: two people doing that would make a conflict.
  unwrittenUnlock: AuditLog | null;
}

// A plan's own isEncrypted only records how it was stored when it was written, and a
// restored backup carries the value of the binder it came from. What counts is how the
// open vault is stored, so every plan entering the session is stamped with that.
function normalizeLoadedPlan(loaded: Plan, encrypted: boolean): Plan {
  return { ...ensurePlanStructure(loaded), isEncrypted: encrypted };
}

// Derives the key for an encrypted vault read from disk and opens it with that key.
async function openLoadedVault(loaded: LoadedVault, passphrase: string | null): Promise<OpenVault> {
  const { version } = loaded;
  if (!loaded.isEncrypted) {
    return { version, plan: normalizeLoadedPlan(loaded.plan, false), key: null, passphrase: null, unsaved: false, unwrittenUnlock: null };
  }
  if (!passphrase) {
    throw new Error('Passphrase required for encrypted plan');
  }
  // Keeps the form that worked, so the vault goes on using the passphrase it was made with.
  return tryPassphraseForms(passphrase, async (form) => {
    const key = await createVaultKey(form, loaded.data.iterations, loaded.data.salt);
    const plan = await decryptPlanWithKey(loaded.data, key.key);
    return { version, plan: normalizeLoadedPlan(plan, true), key, passphrase: form, unsaved: false, unwrittenUnlock: null };
  });
}

// Replaces the vault on disk, then updates `vault` to match. If it throws, neither changed.
// The key alone decides how the vault is stored, so nothing is ever written as plain text
// while the session holds one.
async function writeOpenVault(
  vault: OpenVault,
  nextPlan: Plan,
  { key, passphrase }: Pick<OpenVault, 'key' | 'passphrase'> = vault
): Promise<void> {
  const isEncrypted = key !== null;
  const plan = nextPlan.isEncrypted === isEncrypted ? nextPlan : { ...nextPlan, isEncrypted };
  if (key) {
    await saveEncryptedPlan(await encryptPlanWithKey(plan, key), vault.version);
  } else {
    await savePlainPlan(plan, vault.version);
  }
  Object.assign(vault, { plan, key, passphrase, unsaved: false, unwrittenUnlock: null });
}

// What's kept in memory of a locked binder whose edits couldn't be written: the same thing
// that would have gone to disk, so an encrypted binder needs its passphrase to open again.
async function sealVault({ version, plan, key }: OpenVault): Promise<LoadedVault> {
  return key
    ? { version, isEncrypted: true, data: await encryptPlanWithKey(plan, key) }
    : { version, isEncrypted: false, plan };
}

// Writes a held binder as it is, which needs no passphrase.
async function writeHeldVault(held: LoadedVault): Promise<void> {
  if (held.isEncrypted) {
    await saveEncryptedPlan(held.data, held.version);
  } else {
    await savePlainPlan(held.plan, held.version);
  }
}

function auditEntry(action: string, details: string, changes?: string[]): AuditLog {
  return { id: crypto.randomUUID(), action, details, changes, timestamp: new Date().toISOString() };
}

function withAuditEntry(plan: Plan, entry: AuditLog): Plan {
  return { ...plan, auditLogs: [...(plan.auditLogs || []), entry] };
}

// Logs an unlock in memory only. The next edit writes it.
function logUnlock(vault: OpenVault, entry: AuditLog): void {
  Object.assign(vault, { plan: withAuditEntry(vault.plan, entry), unwrittenUnlock: entry });
}

// The vault on disk isn't stored the way this session expected: someone turned encryption on
// or off on another device, or the file was swapped for another one.
class EncryptionChangedError extends Error {
  constructor(readonly isEncryptedNow: boolean) {
    super(isEncryptedNow ? 'This vault is encrypted now. Enter its passphrase.' : 'This vault is no longer encrypted.');
    this.name = 'EncryptionChangedError';
  }
}

function lockReasonFor(reloadError: unknown): LockReason | null {
  // VaultReadProblemScreen explains this one.
  if (reloadError instanceof VaultReadError) return null;
  if (reloadError instanceof EncryptionChangedError) {
    return reloadError.isEncryptedNow ? 'encryption-added' : 'encryption-removed';
  }
  return reloadError instanceof UnsupportedVaultFormatError ? 'newer-version' : 'cannot-open';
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
      phoneInternet: [],
      householdServices: [],
      memberships: [],
      onlineAccounts: [],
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

// Versions before 1.3.1 logged the old and new values of a changed field, such as
// "securityRecovery.backupCodes: 'old' -> 'new'". Keeps only the field's name.
function withoutLoggedValues(log: AuditLog): AuditLog {
  if (!Array.isArray(log?.changes)) return log;
  return {
    ...log,
    changes: log.changes.map((change) => String(change).replace(/^([^:']*): '[\s\S]*' -> '[\s\S]*'$/, '$1: Value changed')),
  };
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
      phoneInternet: (plan.accounts?.phoneInternet || defaults.accounts.phoneInternet).map(withDefaultSensitivity),
      householdServices: (plan.accounts?.householdServices || defaults.accounts.householdServices).map(withDefaultSensitivity),
      memberships: (plan.accounts?.memberships || defaults.accounts.memberships).map(withDefaultSensitivity),
      onlineAccounts: (plan.accounts?.onlineAccounts || defaults.accounts.onlineAccounts).map(withDefaultSensitivity),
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
    auditLogs: (plan.auditLogs || defaults.auditLogs).map(withoutLoggedValues),
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [vaultIterations, setVaultIterations] = useState<number | null>(null);
  const [isLocked, setIsLocked] = useState(true);
  const [vaultDirConfigured, setVaultDirConfigured] = useState<boolean | null>(null);
  const [isFirstRun, setIsFirstRun] = useState<boolean | null>(null);
  const [isEncrypted, setIsEncrypted] = useState(false);
  const [vaultReadProblem, setVaultReadProblem] = useState<VaultReadProblem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastActivity, setLastActivity] = useState(Date.now());
  const [timeUntilAutoLock, setTimeUntilAutoLock] = useState(DEFAULT_AUTO_LOCK_MINUTES * 60 * 1000);
  const [staleWrite, setStaleWrite] = useState<StaleWrite | null>(null);
  const [lockReason, setLockReason] = useState<LockReason | null>(null);
  const [vaultRefreshedAt, setVaultRefreshedAt] = useState<number | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pdfReminderDismissed, setPdfReminderDismissed] = useState(false);

  // Numbers each first-run check, so only the latest one's answer is used: a slow read of
  // one folder can finish after the user has switched to another or created a binder.
  const firstRunCheckRef = useRef(0);
  const openVaultRef = useRef<OpenVault | null>(null);
  // Edits that couldn't be saved before the session locked. Only set while it's locked.
  const heldVaultRef = useRef<LoadedVault | null>(null);
  // Counts changes to the open binder that were refused and not kept in it. The screen they
  // were made on says so, and may have the only copy.
  const refusedChangesRef = useRef(0);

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
  // createNewPlan() flipped isFirstRun to false.
  useEffect(() => {
    if (vaultDirConfigured !== true) return;
    checkFirstRun();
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
    setLockReason(null);
    setVaultDirConfigured(true);
  };

  // Also exposed as refreshFirstRunStatus: this only runs automatically once, when
  // vaultDirConfigured first flips true. If that moment lands on a directory with an
  // unresolved sync conflict, ConflictGate blocks the UI before this result is ever
  // shown - but the result itself (computed from the not-yet-resolved vault.enc) goes
  // stale the instant the conflict is resolved and a real vault.enc appears. ConflictGate
  // calls the exposed version after resolving to force a fresh read.
  // A vault that can't be read, or is slow to read, is reported as a problem and never as a
  // first run. A slow read keeps going and replaces that report when it finishes.
  const checkFirstRun = async () => {
    const check = ++firstRunCheckRef.current;
    const isLatest = () => firstRunCheckRef.current === check;
    if (heldVaultRef.current) {
      // Unlocking opens the held copy, whatever state the folder is in.
      setIsFirstRun(false);
      setIsEncrypted(heldVaultRef.current.isEncrypted);
      setVaultReadProblem(null);
      return;
    }
    const reportProblem = (problem: VaultReadProblem) => {
      if (!isLatest()) return;
      setIsFirstRun(null);
      setVaultReadProblem(problem);
    };

    const slowTimer = setTimeout(() => reportProblem({ reason: 'slow', message: '' }), SLOW_READ_MS);
    try {
      const { exists, isEncrypted: encrypted } = await hasExistingPlan();
      const wasEncrypted = exists ? await getRememberedEncryption() : null;
      if (!isLatest()) return;
      if (wasEncrypted !== null) {
        // Says so if the file was swapped while nobody was looking, and stops once it's right.
        setLockReason((reason) => {
          if (encrypted !== wasEncrypted) return encrypted ? 'encryption-added' : 'encryption-removed';
          return reason === 'encryption-added' || reason === 'encryption-removed' ? null : reason;
        });
      }
      setIsFirstRun(!exists);
      setIsEncrypted(encrypted);
      setVaultReadProblem(null);
    } catch (error) {
      console.error('Failed to check for existing plan:', error);
      reportProblem(
        error instanceof VaultReadError ? error.problem : { reason: 'other', message: String(error) }
      );
    } finally {
      clearTimeout(slowTimer);
    }
  };

  // Shows `vault` as the open binder, unless the session has been locked or has moved on to
  // another copy since the caller started working with it.
  const showVault = (vault: OpenVault) => {
    if (openVaultRef.current !== vault) return;
    setPlan(vault.plan);
    setIsEncrypted(vault.key !== null);
    setVaultIterations(vault.key?.iterations ?? null);
    setHasUnsavedChanges(vault.unsaved);
    void rememberEncryption(vault.key !== null);
  };

  // Re-reads the vault from disk when its contents are no longer the ones this session
  // opened or saved, i.e. another device wrote it via the sync provider. No-op if locked
  // (nothing to refresh into). If the changed vault can't be opened, the session locks and
  // the start screen says why: what's on screen is out of date and can't be saved.
  //
  // A check nobody asked for only locks once it has seen a change. Failing to read the file
  // doesn't show there was one, and saving stays blocked until it can be read again.
  const reloadOpenVault = async (isRequested: boolean) => {
    const vault = openVaultRef.current;
    if (!vault) return;
    let mustReload = isRequested;
    try {
      const loaded = await loadVault();
      if (!loaded) {
        // Locking would throw away what may now be the only copy.
        if (isRequested && openVaultRef.current === vault) setStaleWrite('missing');
        return;
      }
      // When asked, reopen even an unchanged vault, unless that would drop unsaved edits for
      // no reason: discarding them because of a change elsewhere takes an actual change.
      if (loaded.version.hash === vault.version.hash && (!isRequested || vault.unsaved)) return;
      mustReload = true;
      if (!isRequested && vault.unsaved) {
        // Reloading would drop edits that exist nowhere else, so the user decides.
        if (openVaultRef.current === vault) setStaleWrite('changed');
        return;
      }
      if (loaded.isEncrypted !== (vault.key !== null)) {
        throw new EncryptionChangedError(loaded.isEncrypted);
      }

      const reopened = await openLoadedVault(loaded, vault.passphrase);
      if (openVaultRef.current !== vault) return;
      if (vault.unwrittenUnlock) logUnlock(reopened, vault.unwrittenUnlock);
      openVaultRef.current = reopened;
      showVault(reopened);
      setVaultRefreshedAt(Date.now());
      setStaleWrite(null);
    } catch (err) {
      console.error('Failed to reload the vault:', err);
      if (!mustReload || openVaultRef.current !== vault) return;
      // The user chose to discard their edits for the version on disk. If that can't even be
      // read, hold on to them after all.
      if (isRequested && !(err instanceof VaultReadError)) vault.unsaved = false;
      lockSession(lockReasonFor(err));
      // Finds out how the vault on disk is stored now, or why it can't be read.
      await checkFirstRun();
    }
  };

  const reloadVault = useCallback((isRequested: boolean) => queueVaultTask(() => reloadOpenVault(isRequested)), []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;

    let unlisten: (() => void) | undefined;
    let cancelled = false;

    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        if (cancelled) return;
        return getCurrentWindow().onFocusChanged(({ payload: focused }) => {
          if (focused) void reloadVault(false);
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
  }, [reloadVault]);

  const cancelStaleWrite = () => setStaleWrite(null);

  const reloadVaultAfterStaleWrite = async () => {
    setStaleWrite(null);
    await reloadVault(true);
  };

  // One queued task, so saves made before the conflict was noticed are settled first, and
  // nothing can be saved between the file changing and the binder following it.
  const resolveVaultConflict = (keep: string, reject: string[], confirmDiscard: () => Promise<boolean>) =>
    queueVaultTask(async () => {
      const isKeepingCurrent = keep === VAULT_FILENAME;
      const hasEditsToLose = !isKeepingCurrent && (openVaultRef.current?.unsaved || heldVaultRef.current !== null);
      if (hasEditsToLose && !(await confirmDiscard())) return false;

      await resolveConflict(keep, reject);

      if (hasEditsToLose) {
        if (openVaultRef.current) openVaultRef.current.unsaved = false;
        heldVaultRef.current = null;
        setHasUnsavedChanges(false);
      }
      // Keeping the current version also keeps unsaved edits, with the banner to save them.
      await reloadOpenVault(!isKeepingCurrent);
      return true;
    });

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

  const unlock = async (passphrase?: string) => {
    try {
      setError(null);

      const vault = await queueVaultTask(async () => {
        const held = heldVaultRef.current;
        const loaded = held ?? await loadVault();
        if (!loaded) {
          throw new Error('No saved plan found');
        }
        if (loaded.isEncrypted !== isEncrypted) {
          throw new EncryptionChangedError(loaded.isEncrypted);
        }
        const opened = await openLoadedVault(loaded, passphrase ?? null);
        logUnlock(opened, auditEntry('unlock', 'Plan unlocked and accessed'));
        opened.unsaved = held !== null;
        openVaultRef.current = opened;
        heldVaultRef.current = null;
        return opened;
      });

      showVault(vault);
      setIsLocked(false);
      setLockReason(null);
      setLastActivity(Date.now());

      // Nothing to write unless edits were held from before locking.
      if (!vault.unsaved) return;
      queueVaultTask(() => writeOpenVault(vault, vault.plan)).then(
        () => showVault(vault),
        (err) => {
          console.error('Failed to save after unlocking:', err);
          if (err instanceof VaultStaleError && openVaultRef.current === vault) {
            setStaleWrite('changed');
          }
        }
      );
    } catch (err) {
      if (err instanceof VaultReadError) {
        setIsFirstRun(null);
        setVaultReadProblem(err.problem);
        throw err;
      }
      if (err instanceof EncryptionChangedError) {
        // The start screen was drawn for the other kind of vault. Switch it over, and leave
        // opening this one to the user rather than doing it without saying so.
        setIsEncrypted(err.isEncryptedNow);
        setLockReason(lockReasonFor(err));
        throw err;
      }
      setError(err instanceof Error ? err.message : 'Failed to unlock');
      throw err;
    }
  };

  const lock = () => lockSession(null);

  const lockSession = (reason: LockReason | null) => {
    // Saves still in the queue hold their own reference to the vault and its key, so they
    // finish, but nothing they do can bring the binder back on screen.
    const vault = openVaultRef.current;
    if (vault) void queueVaultTask(() => holdUnsavedChanges(vault));
    openVaultRef.current = null;
    setHasUnsavedChanges(false);
    setVaultIterations(null);
    setPlan(null);
    setIsLocked(true);
    setTimeUntilAutoLock(autoLockTimeoutMs);
    setPdfReminderDismissed(false);
    setStaleWrite(null);
    setLockReason(reason);
  };

  // Runs after every save made before locking. Tries once more to write edits that failed, and
  // if that fails too, holds them for the next unlock.
  const holdUnsavedChanges = async (vault: OpenVault) => {
    if (!vault.unsaved) return;
    try {
      await writeOpenVault(vault, vault.plan);
    } catch (err) {
      console.error('Failed to save before locking, holding the changes:', err);
      heldVaultRef.current = await sealVault(vault);
      setHasUnsavedChanges(true);
      await checkFirstRun();
    }
  };

  const discardHeldChanges = () => queueVaultTask(async () => {
    if (!heldVaultRef.current) return;
    heldVaultRef.current = null;
    setHasUnsavedChanges(false);
    setError(null);
    await checkFirstRun();
  });

  const dismissPdfReminder = () => setPdfReminderDismissed(true);

  // The one way to change the open vault. Changes run one at a time, in the order they were
  // made, each on top of the result of the one before. Resolves once the file has been
  // replaced, and rejects if it wasn't. UnsavedChangesError means the change is in the open
  // binder all the same; after any other error the binder is as it was.
  const queueSave = (change: (vault: OpenVault) => Promise<void>, fallbackError: string): Promise<void> => {
    const vault = openVaultRef.current;
    return queueVaultTask(async () => {
      const isStillOpen = () => openVaultRef.current === vault;
      try {
        if (!vault) {
          throw new Error('No plan loaded');
        }
        if (isStillOpen()) setError(null);
        await change(vault);
        if (isStillOpen()) {
          showVault(vault);
          resetActivity();
        }
      } catch (err) {
        if (err instanceof UnsavedChangesError) {
          if (vault) showVault(vault);
        } else if (isStillOpen()) {
          refusedChangesRef.current++;
          if (err instanceof VaultStaleError) setStaleWrite('changed');
          setError(err instanceof Error ? err.message : fallbackError);
        }
        throw err;
      }
    });
  };

  const savePlan = (edit: Plan, auditAction?: string, auditDetails?: string, changes?: string[], { keepIfNotSaved = true }: SaveOptions = {}): Promise<void> => {
    // The binder this render handed to the caller, so it's what `edit` was copied from.
    const base = plan;
    return queueSave(async (vault) => {
      let updatedPlan: Plan = { ...(base ? (rebaseEdit(base, edit, vault.plan) as Plan) : edit) };
      updatedPlan.updatedAt = new Date().toISOString();

      if (auditAction && auditDetails) {
        updatedPlan = withAuditEntry(updatedPlan, auditEntry(auditAction, auditDetails, changes));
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

      try {
        await writeOpenVault(vault, updatedPlan);
      } catch (err) {
        // With the binder open, a change made elsewhere is for the user to settle, and the
        // form still has the edit. Once it's locked there's no form to go back to.
        const isUsersChoice = err instanceof VaultStaleError && openVaultRef.current !== null;
        if (!keepIfNotSaved || isUsersChoice) throw err;
        Object.assign(vault, { plan: updatedPlan, unsaved: true });
        throw new UnsavedChangesError(err);
      }
    }, 'Failed to save plan');
  };

  const retrySave = () => queueSave((vault) => writeOpenVault(vault, vault.plan), 'Failed to save plan');

  // Re-encrypts the vault with a new key. The session keeps the old key and passphrase until
  // the file has been replaced, so a failure leaves both the vault and the session as they were.
  const replaceKey = async (
    vault: OpenVault,
    passphrase: string,
    iterations: number,
    auditAction: string,
    auditDetails: string
  ) => {
    const key = await createVaultKey(passphrase, iterations);
    // Locked before anything was written: nobody is there to see that the passphrase changed.
    if (openVaultRef.current !== vault) {
      throw new Error('The binder was locked, so nothing was changed');
    }
    await writeOpenVault(vault, withAuditEntry(vault.plan, auditEntry(auditAction, auditDetails)), { key, passphrase });
  };

  // Writes a brand-new binder and opens it. Fails without touching anything if the folder
  // already has one, and then looks at the folder again so the right screen is shown.
  const openNewBinder = async (newPlan: Plan, typedPassphrase: string | undefined) => {
    const passphrase = typedPassphrase && composePassphrase(typedPassphrase);
    try {
      const key = passphrase ? await createVaultKey(passphrase, PBKDF2_ITERATIONS_CURRENT) : null;
      const version = await queueVaultTask(async () =>
        key ? createEncryptedVault(await encryptPlanWithKey(newPlan, key)) : createPlainVault(newPlan)
      );
      firstRunCheckRef.current++;
      openVaultRef.current = { version, plan: newPlan, key, passphrase: passphrase ?? null, unsaved: false, unwrittenUnlock: null };
      showVault(openVaultRef.current);
    } catch (err) {
      void checkFirstRun();
      throw err;
    }

    setIsLocked(false);
    setIsFirstRun(false);
    setLastActivity(Date.now());
  };

  const createNewPlan = async (title: string, passphrase?: string) => {
    try {
      setError(null);
      const newPlan = createEmptyPlan(title, !!passphrase);

      newPlan.auditLogs = [{
        id: crypto.randomUUID(),
        action: 'system_create',
        details: 'New plan created',
        timestamp: new Date().toISOString()
      }];

      await openNewBinder(newPlan, passphrase || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create plan');
      throw err;
    }
  };

  const createDemoPlan = async (passphrase?: string) => {
    try {
      setError(null);
      // Routed through ensurePlanStructure (unlike createNewPlan, which starts every
      // array empty and has nothing to backfill) because demo data populates real
      // entries — without this, every entry's sensitivity stays undefined until the
      // next unlock cycle happens to normalize it.
      const demoPlan = ensurePlanStructure(generateDemoData());
      demoPlan.isEncrypted = !!passphrase;

      demoPlan.auditLogs = [{
        id: crypto.randomUUID(),
        action: 'system_demo',
        details: 'Demo plan populated',
        timestamp: new Date().toISOString()
      }];

      await openNewBinder(demoPlan, passphrase || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create demo plan');
      throw err;
    }
  };

  const addEncryption = (passphrase: string) =>
    queueSave(async (vault) => {
      if (vault.key) {
        throw new Error('Plan is already encrypted');
      }
      await replaceKey(vault, composePassphrase(passphrase), PBKDF2_ITERATIONS_CURRENT, 'system_encrypt', 'Encryption enabled on the plan');
    }, 'Failed to add encryption');

  const changePassphrase = (currentPassphraseInput: string, newPassphrase: string) =>
    queueSave(async (vault) => {
      if (!vault.key) {
        throw new Error('Plan is not encrypted');
      }
      if (!vault.passphrase || !isSamePassphrase(currentPassphraseInput, vault.passphrase)) {
        throw new Error('Current passphrase is incorrect');
      }
      await replaceKey(vault, composePassphrase(newPassphrase), vault.key.iterations, 'system_change_passphrase', 'Passphrase changed');
    }, 'Failed to change passphrase');

  const isCurrentPassphrase = (passphrase: string) =>
    !!openVaultRef.current?.passphrase && isSamePassphrase(passphrase, openVaultRef.current.passphrase);

  // Re-encrypts the vault at the current PBKDF2 count. Opt-in, from Settings, because
  // versions before 1.3.0 can't open the result. The vault as it was is copied into
  // rejected/ first, and nothing is written if that copy fails.
  const upgradeVaultSecurity = async () => {
    try {
      setError(null);
      const iterations = openVaultRef.current?.key?.iterations;
      if (!iterations) {
        throw new Error('Unlock an encrypted vault first');
      }
      if (iterations >= PBKDF2_ITERATIONS_CURRENT) return;

      await archiveVault();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upgrade vault security');
      throw err;
    }

    await queueSave(async (vault) => {
      if (!vault.passphrase) {
        throw new Error('Unlock an encrypted vault first');
      }
      await replaceKey(
        vault,
        vault.passphrase,
        PBKDF2_ITERATIONS_CURRENT,
        'system_encrypt',
        `Vault security upgraded to ${PBKDF2_ITERATIONS_CURRENT.toLocaleString('en-US')} key-derivation rounds`
      );
    }, 'Failed to upgrade vault security');
  };

  const resetPlan = () =>
    queueSave(async (vault) => {
      await clearAllData(vault.version);
      // Nothing to hold on to if the session locked in the meantime.
      vault.unsaved = false;
      openVaultRef.current = null;
      setHasUnsavedChanges(false);
      setStaleWrite(null);
      setVaultIterations(null);
      setPlan(null);
      setIsLocked(true);
      setIsFirstRun(true);
      setIsEncrypted(false);
    }, 'Failed to reset plan');

  // One queued task, so saves in progress are settled first.
  const prepareToClose = (confirmLoss: (reason: string) => Promise<boolean>) => {
    const refusedBefore = refusedChangesRef.current;
    return queueVaultTask(async () => {
      // A change was refused while closing waited for it. Stay open so the user sees that.
      if (refusedChangesRef.current !== refusedBefore) return false;

      const vault = openVaultRef.current;
      const held = heldVaultRef.current;
      try {
        if (vault?.unsaved) {
          await writeOpenVault(vault, vault.plan);
          showVault(vault);
        } else if (held) {
          await writeHeldVault(held);
          heldVaultRef.current = null;
          setHasUnsavedChanges(false);
        }
        return true;
      } catch (err) {
        console.error('Failed to save before closing:', err);
        return confirmLoss(err instanceof Error ? err.message : String(err));
      }
    });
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
        vaultReadProblem,
        refreshFirstRunStatus: checkFirstRun,
        chooseVaultDir,
        unlock,
        lock,
        savePlan,
        hasUnsavedChanges,
        retrySave,
        discardHeldChanges,
        createNewPlan,
        createDemoPlan,
        addEncryption,
        changePassphrase,
        isCurrentPassphrase,
        vaultIterations,
        upgradeVaultSecurity,
        resetPlan,
        error,
        clearError,
        timeUntilAutoLock,
        staleWrite,
        lockReason,
        cancelStaleWrite,
        reloadVaultAfterStaleWrite,
        vaultRefreshedAt,
        resolveVaultConflict,
        prepareToClose,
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
