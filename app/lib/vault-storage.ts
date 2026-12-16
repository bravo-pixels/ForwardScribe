import { invoke } from '@tauri-apps/api/core';
import type { Plan } from '~/types';
import { PBKDF2_ITERATIONS_LEGACY, type RawEncryptedData } from './crypto';

// On-disk format for vault.enc. Deliberately not JSON: Phase 3's acceptance criteria
// requires the file to look like an opaque encrypted blob, not readable structure.
// Byte 0: format version. Byte 1: 0 = plaintext plan JSON follows, 1 = encrypted plan follows.
// Format 1 (encrypted): [salt_len u16][salt][iv_len u16][iv][ciphertext], PBKDF2 at 100,000.
// Format 2 (encrypted): [iterations u32][salt_len u16][salt][iv_len u16][iv][ciphertext].
// Lengths and counts are big-endian. A vault at 100,000 rounds is always written as
// format 1, so versions before 1.3.0 can keep opening it until the user upgrades it.
const FORMAT_VERSION_1 = 1;
const FORMAT_VERSION_2 = 2;
const FLAG_PLAINTEXT = 0;
const FLAG_ENCRYPTED = 1;
const WRITE_DEBOUNCE_MS = 500;

// Thrown when vault.enc was written by a newer ForwardScribe than this one.
export class UnsupportedVaultFormatError extends Error {
  constructor() {
    super('This vault was saved by a newer version of ForwardScribe. Install the latest version to open it.');
    this.name = 'UnsupportedVaultFormatError';
  }
}

export function packEncrypted(data: RawEncryptedData): Uint8Array {
  const { encrypted, iv, salt, iterations } = data;
  const isLegacy = iterations === PBKDF2_ITERATIONS_LEGACY;
  const countLength = isLegacy ? 0 : 4;

  const header = new Uint8Array(2 + countLength + 2 + salt.length + 2 + iv.length);
  const view = new DataView(header.buffer);
  header[0] = isLegacy ? FORMAT_VERSION_1 : FORMAT_VERSION_2;
  header[1] = FLAG_ENCRYPTED;
  let offset = 2;
  if (!isLegacy) {
    view.setUint32(offset, iterations, false);
    offset += 4;
  }
  view.setUint16(offset, salt.length, false);
  header.set(salt, offset + 2);
  offset += 2 + salt.length;
  view.setUint16(offset, iv.length, false);
  header.set(iv, offset + 2);

  const out = new Uint8Array(header.length + encrypted.length);
  out.set(header, 0);
  out.set(encrypted, header.length);
  return out;
}

export function unpackEncrypted(bytes: Uint8Array): RawEncryptedData {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let iterations: number;
  if (bytes[0] === FORMAT_VERSION_1) {
    iterations = PBKDF2_ITERATIONS_LEGACY;
  } else if (bytes[0] === FORMAT_VERSION_2) {
    iterations = view.getUint32(offset, false);
    offset += 4;
  } else {
    throw new UnsupportedVaultFormatError();
  }
  const saltLen = view.getUint16(offset, false);
  offset += 2;
  const salt = bytes.slice(offset, offset + saltLen);
  offset += saltLen;
  const ivLen = view.getUint16(offset, false);
  offset += 2;
  const iv = bytes.slice(offset, offset + ivLen);
  offset += ivLen;
  const encrypted = bytes.slice(offset);

  return { encrypted, iv, salt, iterations };
}

function packPlain(plan: Plan): Uint8Array {
  const body = new TextEncoder().encode(JSON.stringify(plan));
  const out = new Uint8Array(2 + body.length);
  out[0] = FORMAT_VERSION_1;
  out[1] = FLAG_PLAINTEXT;
  out.set(body, 2);
  return out;
}

function unpackPlain(bytes: Uint8Array): Plan {
  const json = new TextDecoder().decode(bytes.slice(2));
  return JSON.parse(json);
}

export interface ConflictFile {
  filename: string;
  mtime: number;
  size: number;
}

// Thrown when a write is attempted after the on-disk vault.enc mtime has moved past
// what we last saw — i.e. another device wrote via the sync provider since our last
// read. Callers must not retry the write silently; the safety belt requires an
// explicit user choice to reload and discard local changes.
export class VaultStaleError extends Error {
  constructor() {
    super('The vault was changed on another device since you last loaded it.');
    this.name = 'VaultStaleError';
  }
}

// Last mtime (unix seconds) we observed for vault.enc, via either a read or a write
// we performed ourselves. Compared against the live disk mtime to detect changes
// made by another device through the sync provider.
let knownMtime: number | null = null;

async function refreshKnownMtime(): Promise<void> {
  try {
    knownMtime = await invoke<number | null>('vault_mtime');
  } catch (err) {
    console.error('Failed to read vault mtime:', err);
  }
}

// Compares the vault's live on-disk mtime to the last mtime we observed. False means
// the file changed since we last read or wrote it.
export async function isVaultUnchangedOnDisk(): Promise<boolean> {
  const current = await invoke<number | null>('vault_mtime');
  return current === knownMtime;
}

export async function listConflicts(): Promise<ConflictFile[]> {
  return invoke<ConflictFile[]>('list_conflicts');
}

export async function resolveConflict(keep: string, reject: string[]): Promise<void> {
  await invoke('resolve_conflict', { keep, reject });
  await refreshKnownMtime();
}

let writeTimer: ReturnType<typeof setTimeout> | null = null;
let pendingBytes: Uint8Array | null = null;

// Coalesces rapid consecutive edits into a single disk write, 500ms after the last
// change. Resolves as soon as the write is scheduled (not once it lands) so the UI
// stays responsive; failures are logged rather than surfaced, consistent with the
// existing background-save error handling in session-context.tsx's unlock().
function scheduleVaultWrite(bytes: Uint8Array): void {
  pendingBytes = bytes;

  if (writeTimer) {
    clearTimeout(writeTimer);
  }

  writeTimer = setTimeout(() => {
    const bytesToWrite = pendingBytes;
    writeTimer = null;
    pendingBytes = null;
    if (!bytesToWrite) return;

    invoke('write_vault', bytesToWrite)
      .then(refreshKnownMtime)
      .catch((err) => {
        console.error('Failed to persist vault:', err);
      });
  }, WRITE_DEBOUNCE_MS);
}

// Flushes any pending debounced write immediately. Used before the app window closes
// so a rapid create-then-quit doesn't lose the last edit, and before telling the user
// something has been saved. Resolves to false if the write failed.
export async function flushPendingVaultWrite(): Promise<boolean> {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (!pendingBytes) return true;

  const bytes = pendingBytes;
  pendingBytes = null;
  try {
    await invoke('write_vault', bytes);
    await refreshKnownMtime();
    return true;
  } catch (err) {
    console.error('Failed to flush pending vault write:', err);
    return false;
  }
}

// Keeps a copy of the vault in its rejected/ folder before a change that replaces all of
// it. Flushes first, so the copy includes the latest edit.
export async function archiveVault(): Promise<void> {
  if (!(await flushPendingVaultWrite())) {
    throw new Error('The latest change could not be saved');
  }
  await invoke('archive_vault');
}

export async function openRejectedFolder(): Promise<void> {
  await invoke('open_rejected_folder');
}

async function readVaultBytes(): Promise<Uint8Array | null> {
  const buffer = await invoke<ArrayBuffer>('read_vault');
  await refreshKnownMtime();
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) return null;
  return bytes;
}

export async function saveEncryptedPlan(encryptedData: RawEncryptedData): Promise<void> {
  scheduleVaultWrite(packEncrypted(encryptedData));
}

export async function savePlainPlan(plan: Plan): Promise<void> {
  scheduleVaultWrite(packPlain(plan));
}

export async function loadEncryptedPlan(): Promise<RawEncryptedData | null> {
  try {
    const bytes = await readVaultBytes();
    if (!bytes || bytes.length < 2 || bytes[1] !== FLAG_ENCRYPTED) return null;
    return unpackEncrypted(bytes);
  } catch (error) {
    if (error instanceof UnsupportedVaultFormatError) throw error;
    console.error('Failed to load encrypted plan:', error);
    return null;
  }
}

export async function loadPlainPlan(): Promise<Plan | null> {
  try {
    const bytes = await readVaultBytes();
    if (!bytes || bytes.length < 2 || bytes[1] !== FLAG_PLAINTEXT) return null;
    return unpackPlain(bytes);
  } catch (error) {
    console.error('Failed to load plain plan:', error);
    return null;
  }
}

export async function hasExistingPlan(): Promise<{ exists: boolean; isEncrypted: boolean }> {
  try {
    const bytes = await readVaultBytes();
    if (!bytes || bytes.length < 2) return { exists: false, isEncrypted: false };
    return { exists: true, isEncrypted: bytes[1] === FLAG_ENCRYPTED };
  } catch (error) {
    console.error('Failed to check for existing plan:', error);
    return { exists: false, isEncrypted: false };
  }
}

// Bypasses the debounce: deletion is rare and deliberate, and should take effect
// immediately rather than being coalesced. There's no delete_vault command, so an
// empty vault.enc is the "no plan" state, matching readVaultBytes()'s treatment of
// a zero-length file the same as a missing one.
export async function clearAllData(): Promise<void> {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  pendingBytes = null;

  try {
    await invoke('write_vault', new Uint8Array(0));
    await refreshKnownMtime();
  } catch (error) {
    console.error('Failed to clear data:', error);
    throw new Error('Failed to clear data');
  }
}

export async function getVaultDir(): Promise<string | null> {
  return invoke<string | null>('get_vault_dir');
}

export async function setVaultDir(path: string): Promise<void> {
  await invoke('set_vault_dir', { path });
}

// Checks an arbitrary candidate folder (not the currently-configured vault dir) for an
// existing vault.enc, so the switch-vault flow can warn before committing to an empty
// folder. Only ever called with a path from the native folder picker or provider
// detection, never from untrusted input.
export async function vaultExistsAt(path: string): Promise<boolean> {
  return invoke<boolean>('vault_exists_at_path', { path });
}

export async function pickVaultDirectory(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({ directory: true, multiple: false });
  if (!selected || Array.isArray(selected)) return null;
  return selected;
}

export interface DetectedProvider {
  name: string;
  path: string;
  note: string | null;
}

export async function detectProviders(): Promise<DetectedProvider[]> {
  return invoke<DetectedProvider[]>('detect_providers');
}

// Creates (or reuses) a ForwardScribe subdirectory inside a detected provider's
// folder and returns its path, so the vault isn't dropped loose at the provider's
// root. set_vault_dir requires its target to already exist, so this must run first.
export async function createProviderSubdir(providerPath: string): Promise<string> {
  return invoke<string>('create_provider_subdir', { providerPath });
}

export async function getProviderName(): Promise<string | null> {
  return invoke<string | null>('get_provider_name');
}

export async function setProviderName(name: string | null): Promise<void> {
  await invoke('set_provider_name', { providerName: name });
}

export async function getProviderTipShown(): Promise<boolean> {
  return invoke<boolean>('get_provider_tip_shown');
}

export async function setProviderTipShown(shown: boolean): Promise<void> {
  await invoke('set_provider_tip_shown', { shown });
}

// Registered lazily and only inside a real Tauri webview, never at static import
// time, so importing this module stays side-effect-free under vitest/jsdom (no
// window.__TAURI_INTERNALS__ there).
if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
  import('@tauri-apps/api/window')
    .then(({ getCurrentWindow }) => {
      const current = getCurrentWindow();
      current.onCloseRequested(async (event) => {
        if (writeTimer || pendingBytes) {
          event.preventDefault();
          await flushPendingVaultWrite();
          await current.close();
        }
      }).catch((err) => {
        console.error('Failed to register vault flush-on-close handler:', err);
      });
    })
    .catch((err) => {
      console.error('Failed to load Tauri window API:', err);
    });
}
