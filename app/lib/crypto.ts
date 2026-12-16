import type { EncryptedData, Plan } from '~/types';

// PBKDF2-SHA256 round counts. Vaults and backups made before 1.3.0 used 100,000 and
// don't record a count; newer ones record theirs (vault.enc format 2, backup version 2).
// An existing vault keeps its count until the user chooses Upgrade vault security in
// Settings, so a device still on an older version can keep opening it until then.
export const PBKDF2_ITERATIONS_LEGACY = 100_000;
export const PBKDF2_ITERATIONS_CURRENT = 600_000;
// Bounds for a count read from a file: lower would be a downgrade, and higher would
// freeze the app deriving the key. Either means the file is damaged.
const PBKDF2_ITERATIONS_MIN = PBKDF2_ITERATIONS_LEGACY;
const PBKDF2_ITERATIONS_MAX = 10_000_000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;

// The raw (non-base64) form of EncryptedData. This is what the AES-GCM primitives
// naturally produce/consume; EncryptedData's base64 strings only exist because the
// encrypted export/import feature embeds ciphertext inside a JSON file. The vault.enc
// save/load path uses these raw bytes directly so it isn't paying to encode to base64
// and immediately decode back, on every save.
export interface RawEncryptedData {
  encrypted: Uint8Array;
  iv: Uint8Array;
  salt: Uint8Array;
  iterations: number;
}

export function isSupportedIterationCount(iterations: number): boolean {
  return Number.isInteger(iterations) && iterations >= PBKDF2_ITERATIONS_MIN && iterations <= PBKDF2_ITERATIONS_MAX;
}

export async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  if (!isSupportedIterationCount(iterations)) {
    throw new Error('Incorrect passphrase or corrupted data');
  }
  const encoder = new TextEncoder();
  const passphraseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveBits', 'deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    passphraseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// A key derived once and reused for every save until the vault is locked, so a save
// doesn't spend a full PBKDF2 derivation. Each save still gets a fresh random IV, which
// is what AES-GCM needs; the salt stays the vault's own until the key is replaced.
export interface VaultKey {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
}

export async function createVaultKey(
  passphrase: string,
  iterations: number,
  salt: Uint8Array = crypto.getRandomValues(new Uint8Array(SALT_LENGTH))
): Promise<VaultKey> {
  return { key: await deriveKey(passphrase, salt, iterations), salt, iterations };
}

export async function encryptPlanWithKey(plan: Plan, vaultKey: VaultKey): Promise<RawEncryptedData> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const data = new TextEncoder().encode(JSON.stringify(plan));

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    vaultKey.key,
    data
  );

  return {
    encrypted: new Uint8Array(encryptedBuffer),
    iv,
    salt: vaultKey.salt,
    iterations: vaultKey.iterations,
  };
}

export async function decryptPlanWithKey(data: RawEncryptedData, key: CryptoKey): Promise<Plan> {
  try {
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: data.iv as BufferSource },
      key,
      data.encrypted as BufferSource
    );

    return JSON.parse(new TextDecoder().decode(decryptedBuffer));
  } catch (error) {
    throw new Error('Incorrect passphrase or corrupted data');
  }
}

export async function encryptPlanRaw(plan: Plan, passphrase: string, iterations: number): Promise<RawEncryptedData> {
  return encryptPlanWithKey(plan, await createVaultKey(passphrase, iterations));
}

export async function decryptPlanRaw(data: RawEncryptedData, passphrase: string): Promise<Plan> {
  return decryptPlanWithKey(data, await deriveKey(passphrase, data.salt, data.iterations));
}

// Base64 form, used only by the encrypted export/import feature (export.tsx), which
// embeds ciphertext as a string inside a JSON file. The vault.enc save/load path uses
// encryptPlanRaw/decryptPlanRaw directly and never touches base64.
// A backup at the legacy count leaves out `iterations`, so it stays identical to a
// pre-1.3.0 (version 1) backup that older versions can still import.
export async function encryptPlan(plan: Plan, passphrase: string, iterations: number): Promise<EncryptedData> {
  const raw = await encryptPlanRaw(plan, passphrase, iterations);
  return {
    encrypted: await bytesToBase64(raw.encrypted),
    iv: await bytesToBase64(raw.iv),
    salt: await bytesToBase64(raw.salt),
    ...(iterations === PBKDF2_ITERATIONS_LEGACY ? {} : { iterations }),
  };
}

export async function decryptPlan(encryptedData: EncryptedData, passphrase: string): Promise<Plan> {
  return decryptPlanRaw(
    {
      encrypted: await base64ToBytes(encryptedData.encrypted),
      iv: await base64ToBytes(encryptedData.iv),
      salt: await base64ToBytes(encryptedData.salt),
      iterations: encryptedData.iterations ?? PBKDF2_ITERATIONS_LEGACY,
    },
    passphrase
  );
}

// Native-code base64 encode via the browser's Blob/FileReader implementation, instead
// of a char-by-char JS loop. Negligible at today's vault sizes, but this runs on every
// save and becomes the dominant cost once large document attachments exist (Phase 10).
// Exported (rather than kept private to bytesToBase64) so callers already holding a
// Blob/File — e.g. an uploaded document attachment — can skip the Uint8Array roundtrip.
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      resolve(dataUrl.slice(dataUrl.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob as base64'));
    reader.readAsDataURL(blob);
  });
}

export function bytesToBase64(bytes: Uint8Array): Promise<string> {
  return blobToBase64(new Blob([bytes as BlobPart]));
}

// Native-code base64 decode via fetch() on a data: URL, instead of atob() plus a
// char-by-char loop to build the Uint8Array.
export async function base64ToBytes(base64: string): Promise<Uint8Array> {
  const response = await fetch(`data:application/octet-stream;base64,${base64}`);
  return new Uint8Array(await response.arrayBuffer());
}


export function calculatePassphraseStrength(passphrase: string): {
  score: number;
  label: string;
  feedback: string[];
} {
  let score = 0;
  const feedback: string[] = [];

  if (passphrase.length >= 8) score++;
  if (passphrase.length >= 12) score++;
  if (passphrase.length >= 16) score++;

  if (/[a-z]/.test(passphrase)) score++;
  if (/[A-Z]/.test(passphrase)) score++;
  if (/\d/.test(passphrase)) score++;
  if (/[^a-zA-Z\d]/.test(passphrase)) score++;

  if (passphrase.length < 12) {
    feedback.push('Use at least 12 characters');
  }
  if (!/[a-z]/.test(passphrase) || !/[A-Z]/.test(passphrase)) {
    feedback.push('Mix uppercase and lowercase letters');
  }
  if (!/\d/.test(passphrase)) {
    feedback.push('Include numbers');
  }
  if (!/[^a-zA-Z\d]/.test(passphrase)) {
    feedback.push('Include special characters');
  }

  let label = 'Weak';
  if (score >= 5) label = 'Fair';
  if (score >= 6) label = 'Good';
  if (score >= 7) label = 'Strong';

  return { score, label, feedback };
}
