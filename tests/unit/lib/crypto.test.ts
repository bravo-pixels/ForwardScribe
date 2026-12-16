import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { encryptPlan, decryptPlan, encryptPlanRaw, decryptPlanRaw, calculatePassphraseStrength, bytesToBase64, base64ToBytes, PBKDF2_ITERATIONS_LEGACY, PBKDF2_ITERATIONS_CURRENT } from '~/lib/crypto';
import type { Plan } from '~/types';

const mockPlan: Plan = {
  version: 1,
  id: 'test-id',
  contacts: [
    { id: '1', name: 'Alice', relationship: 'Spouse', phone: '123-456-7890', email: '', address: '', priority: 'primary' }
  ],
  preferences: { showEncryptionWarning: true, autoLockMinutes: 15, auditLogRetention: 'all' },
  updatedAt: new Date().toISOString(),
  auditLogs: []
} as unknown as Plan;

describe('Cryptography (crypto.ts)', () => {
  describe('Encryption & Decryption', () => {
    it('should symmetrically encrypt and decrypt a Plan', async () => {
      const passphrase = 'SuperSecretPassword123!';
      const encrypted = await encryptPlan(mockPlan, passphrase, PBKDF2_ITERATIONS_LEGACY);
      
      expect(encrypted.encrypted).toBeDefined();
      expect(encrypted.iv).toBeDefined();
      expect(encrypted.salt).toBeDefined();
      expect(typeof encrypted.encrypted).toBe('string');
  
      const decrypted = await decryptPlan(encrypted, passphrase);
      expect(decrypted).toEqual(mockPlan);
    });
  
    it('should fail to decrypt with the wrong passphrase', async () => {
      const passphrase = 'RightPassword123!';
      const encrypted = await encryptPlan(mockPlan, passphrase, PBKDF2_ITERATIONS_LEGACY);
      
      await expect(decryptPlan(encrypted, 'WrongPassword456!')).rejects.toThrow('Incorrect passphrase or corrupted data');
    });
  
    it('should fail to decrypt corrupted data', async () => {
      const passphrase = 'Password123!';
      const encrypted = await encryptPlan(mockPlan, passphrase, PBKDF2_ITERATIONS_LEGACY);
      
      // Corrupt the encrypted data payload
      encrypted.encrypted = 'MANGLED' + encrypted.encrypted.substring(7);
      
      await expect(decryptPlan(encrypted, passphrase)).rejects.toThrow('Incorrect passphrase or corrupted data');
    });

    it('should symmetrically encrypt and decrypt a Plan via the raw (non-base64) vault save/load path', async () => {
      const passphrase = 'SuperSecretPassword123!';
      const raw = await encryptPlanRaw(mockPlan, passphrase, PBKDF2_ITERATIONS_LEGACY);

      expect(raw.encrypted).toBeInstanceOf(Uint8Array);
      expect(raw.iv).toBeInstanceOf(Uint8Array);
      expect(raw.salt).toBeInstanceOf(Uint8Array);

      const decrypted = await decryptPlanRaw(raw, passphrase);
      expect(decrypted).toEqual(mockPlan);
    });

    it('should fail to decrypt raw data with the wrong passphrase', async () => {
      const raw = await encryptPlanRaw(mockPlan, 'RightPassword123!', PBKDF2_ITERATIONS_LEGACY);
      await expect(decryptPlanRaw(raw, 'WrongPassword456!')).rejects.toThrow('Incorrect passphrase or corrupted data');
    });

    it('should round-trip Document attachments unchanged (Phase 10) since they are just more JSON inside the same AES-GCM blob', async () => {
      const planWithAttachment: Plan = {
        ...mockPlan,
        documents: [
          {
            id: 'doc-1',
            title: 'Deed',
            locationType: 'physical',
            location: 'Safe',
            details: '',
            notes: '',
            sensitivity: 'normal',
            attachments: [
              { filename: 'deed.pdf', mimeType: 'application/pdf', size: 12345, data: 'QUJDRA==' },
              { filename: 'survey.jpg', mimeType: 'image/jpeg', size: 6789, data: 'RUZHSA==' },
            ],
          },
        ],
      } as unknown as Plan;

      const passphrase = 'SuperSecretPassword123!';
      const raw = await encryptPlanRaw(planWithAttachment, passphrase, PBKDF2_ITERATIONS_LEGACY);
      const decrypted = await decryptPlanRaw(raw, passphrase);

      expect(decrypted).toEqual(planWithAttachment);
    });
  });

  describe('calculatePassphraseStrength', () => {
    it('should correctly calculate weak strength', () => {
      const result = calculatePassphraseStrength('weak');
      expect(result.label).toBe('Weak');
      expect(result.score).toBeLessThan(5);
      expect(result.feedback.length).toBeGreaterThan(0);
    });

    it('should correctly calculate strong strength', () => {
      const result = calculatePassphraseStrength('VeryStrongP@ssw0rd!');
      expect(result.label).toBe('Strong');
      expect(result.score).toBeGreaterThanOrEqual(7);
      expect(result.feedback).toEqual([]);
    });

    it('should provide specific feedback for missing requirements', () => {
      const noNumbers = calculatePassphraseStrength('VeryStrongPassword!');
      expect(noNumbers.feedback).toContain('Include numbers');

      const noSpecial = calculatePassphraseStrength('VeryStrongPassword123');
      expect(noSpecial.feedback).toContain('Include special characters');
    });
  });

  describe('Base64 byte conversion', () => {
    it('should correctly convert bytes to Base64 and back symmetrically', async () => {
      const originalString = 'Hello World Base64 Test! 12345';
      const bytes = new TextEncoder().encode(originalString);

      const base64 = await bytesToBase64(bytes);
      expect(typeof base64).toBe('string');

      const decodedBytes = await base64ToBytes(base64);
      const decodedString = new TextDecoder().decode(decodedBytes);

      expect(decodedString).toBe(originalString);
    });
  });
});

describe('PBKDF2 round counts in backups', () => {
  const FIXTURE_PLAN = JSON.parse(readFileSync('tests/fixtures/format-1-plan.json', 'utf8'));
  const FIXTURE_PASSPHRASE = 'fixture passphrase 1.2.1';

  it('restores a version 1 backup made by 1.2.1, which records no round count', async () => {
    const backup = JSON.parse(readFileSync('tests/fixtures/backup-version-1.json', 'utf8'));
    expect(backup.version).toBe(1);
    expect(backup.data.iterations).toBeUndefined();
    expect(await decryptPlan(backup.data, FIXTURE_PASSPHRASE)).toEqual(FIXTURE_PLAN);
  });

  it('leaves the round count out at 100,000, so the backup matches the 1.2.1 format', async () => {
    const data = await encryptPlan(mockPlan, 'pass', PBKDF2_ITERATIONS_LEGACY);
    expect(Object.keys(data).sort()).toEqual(['encrypted', 'iv', 'salt']);
  });

  it('records 600,000 rounds and decrypts with them', async () => {
    const data = await encryptPlan(mockPlan, 'pass', PBKDF2_ITERATIONS_CURRENT);
    expect(data.iterations).toBe(600_000);
    expect(await decryptPlan(data, 'pass')).toEqual(mockPlan);
    await expect(decryptPlan({ ...data, iterations: undefined }, 'pass')).rejects.toThrow(
      'Incorrect passphrase or corrupted data'
    );
  });
});
