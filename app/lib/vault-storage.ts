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
// Matches EXPECTED_VAULT_HEADER in vault.rs.
const EXPECTED_VAULT_HEADER = 'expected-vault';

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

// Thrown when vault.enc no longer has the contents a save was based on, i.e. another device
// wrote via the sync provider since. Callers must not retry the write silently; the safety
// belt requires an explicit user choice to reload and discard local changes.
export class VaultStaleError extends Error {
  constructor() {
    super('The vault was changed on another device since you last loaded it.');
    this.name = 'VaultStaleError';
  }
}

// Thrown when an edit couldn't be written to disk but is still in the open binder, waiting for
// a save that works. The edit isn't lost, so forms must not stay open and submit it again.
export class UnsavedChangesError extends Error {
  constructor(cause: unknown) {
    super(`Your changes couldn't be saved: ${toError(cause).message}`);
    this.name = 'UnsavedChangesError';
  }
}

// Identifies the contents of vault.enc that an open binder came from, by SHA-256. A save
// goes ahead only while the file still has them, which vault.rs checks just before replacing
// it, and then moves the version on to what it wrote. Opening the vault again makes a new
// one, so a save based on the older copy is refused.
export interface VaultVersion {
  hash: string;
}

async function contentHash(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Everything that reads or writes the open vault takes its turn here, in the order it was
// asked for, so a save can't overlap another save, a reload, an unlock or a deletion.
let vaultQueue: Promise<unknown> = Promise.resolve();

// A task must not queue another one and wait for it: that would never finish.
export function queueVaultTask<T>(task: () => Promise<T>): Promise<T> {
  const run = vaultQueue.then(task);
  vaultQueue = run.then(() => {}, () => {});
  return run;
}

// Resolves once everything queued so far has finished, whether or not it succeeded.
export async function waitForVaultQueue(): Promise<void> {
  await vaultQueue;
}

export async function listConflicts(): Promise<ConflictFile[]> {
  return invoke<ConflictFile[]>('list_conflicts');
}

// Matches VAULT_FILENAME in vault.rs.
export const VAULT_FILENAME = 'vault.enc';

// Call it from a queued task (see resolveVaultConflict in session-context).
export async function resolveConflict(keep: string, reject: string[]): Promise<void> {
  await invoke('resolve_conflict', { keep, reject });
}

// Writes straight away and resolves once the file has been replaced. Call it from a queued
// task, with the version the contents are based on.
async function writeVault(bytes: Uint8Array, version: VaultVersion): Promise<void> {
  const hash = await contentHash(bytes);
  try {
    await invoke('write_vault', bytes, { headers: { [EXPECTED_VAULT_HEADER]: version.hash } });
  } catch (error) {
    throw toWriteError(error);
  }
  version.hash = hash;
}

function toWriteError(error: unknown): Error {
  if (error && typeof error === 'object' && 'reason' in error && error.reason === 'changed') {
    return new VaultStaleError();
  }
  return toError(error);
}

// Tauri commands reject with a string or a { reason, message } object, never an Error.
function toError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (error && typeof error === 'object' && 'message' in error) return new Error(String(error.message));
  return new Error(String(error));
}

// Keeps a copy of the vault in its rejected/ folder before a change that replaces all of
// it. Waits for saves in progress, so the copy includes the latest edit.
export async function archiveVault(): Promise<void> {
  await queueVaultTask(() => invoke('archive_vault'));
}

export async function openRejectedFolder(): Promise<void> {
  await invoke('open_rejected_folder');
}

// 'slow' is added by session-context when a read hasn't finished after a few seconds; the
// others mirror ReadProblem in vault.rs.
export interface VaultReadProblem {
  reason: 'folder-missing' | 'not-downloaded' | 'no-permission' | 'other' | 'slow';
  message: string;
}

// Thrown when the vault couldn't be read, as opposed to there being no vault. Callers must
// never treat it as a first run.
export class VaultReadError extends Error {
  readonly problem: VaultReadProblem;

  constructor(problem: VaultReadProblem) {
    super(problem.message);
    this.name = 'VaultReadError';
    this.problem = problem;
  }
}

function toVaultReadError(error: unknown): VaultReadError {
  if (error && typeof error === 'object' && 'reason' in error && 'message' in error) {
    return new VaultReadError(error as VaultReadProblem);
  }
  return new VaultReadError({ reason: 'other', message: toError(error).message });
}

async function readVaultBytes(): Promise<Uint8Array | null> {
  let buffer: ArrayBuffer;
  try {
    buffer = await invoke<ArrayBuffer>('read_vault');
  } catch (error) {
    throw toVaultReadError(error);
  }
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) return null;
  return bytes;
}

export async function saveEncryptedPlan(encryptedData: RawEncryptedData, version: VaultVersion): Promise<void> {
  await writeVault(packEncrypted(encryptedData), version);
}

export async function savePlainPlan(plan: Plan, version: VaultVersion): Promise<void> {
  await writeVault(packPlain(plan), version);
}

// Writes a new vault, and only succeeds if there isn't one already (checked in Rust as the
// file is written).
async function createVault(bytes: Uint8Array): Promise<VaultVersion> {
  const hash = await contentHash(bytes);
  try {
    await invoke('create_vault', bytes);
  } catch (error) {
    throw toError(error);
  }
  return { hash };
}

export async function createEncryptedVault(encryptedData: RawEncryptedData): Promise<VaultVersion> {
  return createVault(packEncrypted(encryptedData));
}

export async function createPlainVault(plan: Plan): Promise<VaultVersion> {
  return createVault(packPlain(plan));
}

export type LoadedVault = { version: VaultVersion } & (
  | { isEncrypted: true; data: RawEncryptedData }
  | { isEncrypted: false; plan: Plan }
);

// Null means there's no plan. The version only counts as opened once the caller keeps it,
// so a vault that can't be decrypted or parsed leaves the older version in force and can't
// be overwritten by a save based on it.
export async function loadVault(): Promise<LoadedVault | null> {
  const bytes = await readVaultBytes();
  if (!bytes) return null;
  const version = { hash: await contentHash(bytes) };
  const isEncrypted = isEncryptedVault(bytes);
  try {
    return isEncrypted
      ? { version, isEncrypted, data: unpackEncrypted(bytes) }
      : { version, isEncrypted, plan: unpackPlain(bytes) };
  } catch (error) {
    if (error instanceof UnsupportedVaultFormatError) throw error;
    throw new VaultReadError({ reason: 'other', message: `vault.enc is damaged: ${toError(error).message}` });
  }
}

// Throws VaultReadError if the vault couldn't be read. Only a missing or empty vault.enc
// means there's no plan.
export async function hasExistingPlan(): Promise<{ exists: boolean; isEncrypted: boolean }> {
  const bytes = await readVaultBytes();
  if (!bytes) return { exists: false, isEncrypted: false };
  return { exists: true, isEncrypted: isEncryptedVault(bytes) };
}

function isEncryptedVault(bytes: Uint8Array): boolean {
  if (bytes.length < 2) {
    throw new VaultReadError({ reason: 'other', message: 'vault.enc is damaged: it is too short to be a vault' });
  }
  return bytes[1] === FLAG_ENCRYPTED;
}

// Moves the vault to its rejected/ folder and leaves an empty vault.enc, which is the "no
// plan" state: readVaultBytes() treats a zero-length file the same as a missing one. Call it
// from a queued task, with the version being deleted; refused if that isn't what's on disk.
export async function clearAllData(version: VaultVersion): Promise<void> {
  try {
    await invoke('clear_vault', { expected: version.hash });
  } catch (error) {
    throw toWriteError(error);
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

// Whether the vault in the current folder was encrypted when this Mac last had it open. Null if
// it hasn't been, or if that can't be told: it's only used for a warning.
export async function getRememberedEncryption(): Promise<boolean | null> {
  try {
    return await invoke<boolean | null>('get_vault_encrypted');
  } catch (error) {
    console.error('Failed to read whether the vault was encrypted:', error);
    return null;
  }
}

export async function rememberEncryption(encrypted: boolean): Promise<void> {
  try {
    await invoke('set_vault_encrypted', { encrypted });
  } catch (error) {
    console.error('Failed to remember whether the vault is encrypted:', error);
  }
}

export async function getProviderTipShown(): Promise<boolean> {
  return invoke<boolean>('get_provider_tip_shown');
}

export async function setProviderTipShown(shown: boolean): Promise<void> {
  await invoke('set_provider_tip_shown', { shown });
}
