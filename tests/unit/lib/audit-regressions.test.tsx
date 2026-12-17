// Regression tests from the December 2026 audit of ForwardScribe 1.3.0. Each describes the
// correct behavior and starts with its finding number. `it.fails` marks one that isn't fixed
// yet: it must be changed to `it` when the fix lands, because vitest then reports it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import { checkExpectedVault } from '../../vault-hash';

// In-memory "disk" behind the real vault-storage + crypto + session-context.
const disk: { bytes: Uint8Array | null; mtime: number; failRead: any; failWrite: any; readGate: Promise<void> | null; wasEncrypted: boolean | null; } =
  { bytes: null, mtime: 0, failRead: null, failWrite: null, readGate: null, wasEncrypted: null };
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args: any, options: any) => {
    switch (cmd) {
      case 'get_vault_dir': return '/v';
      case 'get_vault_encrypted': return disk.wasEncrypted;
      case 'set_vault_encrypted': disk.wasEncrypted = args.encrypted; return null;
      case 'read_vault': if (disk.readGate) await disk.readGate; if (disk.failRead) throw disk.failRead; return (disk.bytes ?? new Uint8Array(0)).slice().buffer;
      case 'write_vault': if (disk.failWrite) throw disk.failWrite; checkExpectedVault(disk.bytes, options); disk.bytes = new Uint8Array(args); disk.mtime++; return null;
      case 'create_vault':
        if (disk.bytes?.length) throw 'There is already a binder in this folder';
        if (disk.failWrite) throw disk.failWrite; disk.bytes = new Uint8Array(args); disk.mtime++; return null;
      case 'clear_vault': checkExpectedVault(disk.bytes, { headers: { 'expected-vault': args.expected } }); if (disk.failWrite) throw disk.failWrite; disk.bytes = new Uint8Array(0); return null;
      case 'resolve_conflict': if (args.keep !== 'vault.enc') disk.bytes = conflict!; disk.mtime = 500; return null;
      default: return null;
    }
  }),
}));
let conflict: Uint8Array | null = null;

let S: any, VS: any, C: any, s: any;
const real = (ms: number) => new Promise(r => setTimeout(r, ms));
function Probe() { s = S.useSession(); return null; }
async function boot() {
  vi.resetModules();
  C = await import('~/lib/crypto'); VS = await import('~/lib/vault-storage'); S = await import('~/lib/session-context');
  render(<S.SessionProvider><Probe /></S.SessionProvider>);
  await act(() => real(50));
}
const settle = () => act(() => real(800));
async function remoteVault(title: string, pass: string) {
  const k = await C.createVaultKey(pass, 100000);
  return VS.packEncrypted(await C.encryptPlanWithKey({ ...S.createEmptyPlan(title, true) }, k));
}
async function openDisk(pass: string) { return C.decryptPlanRaw(VS.unpackEncrypted(disk.bytes), pass); }

beforeEach(() => { Object.assign(disk, { bytes: null, mtime: 0, failRead: null, failWrite: null, readGate: null, wasEncrypted: null }); vi.spyOn(console, 'error').mockImplementation(() => {}); });
// Waits so a save still in the queue can't land on the next test's disk.
afterEach(async () => { cleanup(); await VS?.waitForVaultQueue(); });

const attempt = async (f: () => Promise<any>) => { let e: any; await act(async () => { await f().catch((x: any) => { e = x ?? 'failed'; }); }); return e; };
const opens = (pass: string) => openDisk(pass).then((p: any) => p.title, () => null);

describe('audit regressions', () => {
  it('1: a vault that cannot be read is not treated as a first run', async () => {
    await boot(); disk.bytes = await remoteVault('REAL BINDER', 'correct horse'); disk.mtime = 10; cleanup();
    disk.failRead = 'Operation timed out (os error 60)';
    await boot();
    expect(s.isFirstRun).not.toBe(true);
  }, 30000);

  it('1: the reason a vault could not be read reaches the screen', async () => {
    await boot(); cleanup();
    disk.failRead = { reason: 'folder-missing', message: 'No such file or directory' };
    await boot();
    expect(s.isFirstRun).toBeNull();
    expect(s.vaultReadProblem).toEqual(disk.failRead);

    disk.failRead = null; disk.bytes = await remoteVault('BACK', 'correct horse');
    await act(() => s.refreshFirstRunStatus());
    expect(s.vaultReadProblem).toBeNull();
    expect(s.isFirstRun).toBe(false);
  }, 30000);

  it('1: a slow read is reported as slow, never as a first run, and finishes by itself', async () => {
    await boot(); disk.bytes = await remoteVault('SLOW', 'correct horse'); cleanup();
    let finish = () => {};
    disk.readGate = new Promise<void>(r => { finish = r; });
    await boot(); await act(() => real(5200));
    expect(s.isFirstRun).toBeNull();
    expect(s.vaultReadProblem.reason).toBe('slow');
    await act(async () => { finish(); await real(50); });
    expect(s.vaultReadProblem).toBeNull();
    expect(s.isFirstRun).toBe(false);
  }, 30000);

  it.each(['createNewPlan', 'createDemoPlan'])('1: %s never replaces an existing vault', async (create) => {
    await boot(); expect(s.isFirstRun).toBe(true);
    // Arrives after the app decided this was a first run, as a sync can.
    disk.bytes = await remoteVault('REAL BINDER', 'correct horse'); disk.mtime = 10;
    const args = create === 'createNewPlan' ? ['NEW', 'another passphrase'] : ['another passphrase'];
    expect(await attempt(() => s[create](...args))).toBeTruthy(); await settle();
    expect(await opens('correct horse')).toBe('REAL BINDER');
    expect(s.isLocked).toBe(true);
    expect(s.isFirstRun).toBe(false);
  }, 30000);

  it('1: a read that fails while unlocking is reported as a read problem', async () => {
    await boot(); disk.bytes = await remoteVault('V', 'correct horse'); disk.mtime = 10; cleanup(); await boot();
    disk.failRead = { reason: 'no-permission', message: 'Operation not permitted' };
    expect(await attempt(() => s.unlock('correct horse'))).toBeTruthy();
    expect(s.vaultReadProblem.reason).toBe('no-permission');
    expect(s.isLocked).toBe(true);
  }, 30000);

  it('2: restoring a backup of an unencrypted binder keeps an encrypted vault encrypted', async () => {
    await boot(); await act(() => s.createNewPlan('ENC', 'correct horse')); await settle();
    await attempt(() => s.savePlan({ ...S.createEmptyPlan('Restored', false) })); await settle();
    expect(disk.bytes![1]).toBe(1);
  }, 30000);

  it('3: a vault that fails to reload is never overwritten by the next save', async () => {
    await boot(); await act(() => s.createNewPlan('MINE', 'old passphrase')); await settle();
    disk.bytes = await remoteVault('PARTNER EDITS', 'new passphrase'); disk.mtime = 99;
    await attempt(() => s.savePlan({ ...s.plan, title: 'x' }));
    await act(() => s.reloadVaultAfterStaleWrite());
    if (s.plan) await attempt(() => s.savePlan({ ...s.plan, title: 'MINE v2' }));
    await settle();
    expect(await opens('new passphrase')).toBe('PARTNER EDITS');
  }, 30000);

  it('3: a reload that cannot open the changed vault locks, says why, and takes the new passphrase', async () => {
    await boot(); await act(() => s.createNewPlan('MINE', 'old passphrase')); await settle();
    disk.bytes = await remoteVault('PARTNER EDITS', 'new passphrase');
    await act(() => s.reloadVaultAfterStaleWrite());
    expect(s.isLocked).toBe(true);
    expect(s.plan).toBeNull();
    expect(s.lockReason).toBe('cannot-open');

    expect(await attempt(() => s.unlock('old passphrase'))).toBeTruthy();
    expect(s.lockReason).toBe('cannot-open');
    await act(() => s.unlock('new passphrase'));
    expect(s.plan.title).toBe('PARTNER EDITS');
    expect(s.lockReason).toBeNull();
  }, 30000);

  it('3: a reload names a vault saved by a newer version, or one that cannot be read', async () => {
    await boot(); await act(() => s.createNewPlan('MINE', 'old passphrase')); await settle();
    const mine = disk.bytes!;
    disk.bytes = mine.slice(); disk.bytes[0] = 9;
    await act(() => s.reloadVaultAfterStaleWrite());
    expect(s.lockReason).toBe('newer-version');

    disk.bytes = mine;
    await act(() => s.unlock('old passphrase')); await settle();
    disk.failRead = { reason: 'folder-missing', message: 'gone' };
    await act(() => s.reloadVaultAfterStaleWrite());
    expect(s.isLocked).toBe(true);
    expect(s.lockReason).toBeNull();
    expect(s.vaultReadProblem.reason).toBe('folder-missing');
  }, 30000);

  it('3: a binder whose file has disappeared stays open, since it may be the last copy', async () => {
    await boot(); await act(() => s.createNewPlan('MINE', 'old passphrase')); await settle();
    disk.bytes = null;
    expect(await attempt(() => s.savePlan({ ...s.plan, title: 'x' }))).toBeTruthy();
    expect(s.staleWrite).toBe('changed');
    await act(() => s.reloadVaultAfterStaleWrite());
    expect(s.staleWrite).toBe('missing');
    expect(s.plan.title).toBe('MINE');
    expect(disk.bytes).toBeNull();
  }, 30000);

  describe('a partner turns on encryption while this Mac has the binder open', () => {
    let theirs: Uint8Array;
    beforeEach(async () => {
      await boot(); await act(() => s.createNewPlan('MINE')); await settle();
      theirs = disk.bytes = await remoteVault('ENCRYPTED BY PARTNER', 'their passphrase');
    });

    it('never overwrites their vault with plain text', async () => {
      expect(await attempt(() => s.savePlan({ ...s.plan, title: 'MINE v2' }))).toBeTruthy();
      expect(s.staleWrite).toBe('changed');
      expect(await attempt(() => s.savePlan({ ...s.plan, title: 'MINE v3' }))).toBeTruthy();
      await settle();
      expect(disk.bytes).toBe(theirs);
    }, 30000);

    it('locks on reload, asks for the passphrase, and stays encrypted from then on', async () => {
      await act(() => s.reloadVaultAfterStaleWrite());
      expect([s.isLocked, s.plan, s.lockReason, s.isEncrypted]).toEqual([true, null, 'encryption-added', true]);

      await act(() => s.unlock('their passphrase'));
      await act(() => s.savePlan({ ...s.plan, title: 'BOTH' }));
      expect(disk.bytes![1]).toBe(1);
      expect(await opens('their passphrase')).toBe('BOTH');
    }, 30000);

    it('asks for the passphrase when it happened while the binder was locked here', async () => {
      act(() => s.lock());
      expect(await attempt(() => s.unlock())).toBeTruthy();
      expect([s.isLocked, s.lockReason, s.isEncrypted]).toEqual([true, 'encryption-added', true]);
      await act(() => s.unlock('their passphrase'));
      expect(s.plan.title).toBe('ENCRYPTED BY PARTNER');
    }, 30000);
  });

  it('a vault that stopped being encrypted is not opened without saying so', async () => {
    await boot(); disk.bytes = await remoteVault('MINE', 'old passphrase'); cleanup(); await boot();
    const plain = new TextEncoder().encode(JSON.stringify(S.createEmptyPlan('PLAIN', false)));
    disk.bytes = new Uint8Array([1, 0, ...plain]);
    expect(await attempt(() => s.unlock('old passphrase'))).toBeTruthy();
    expect([s.isLocked, s.plan, s.lockReason, s.isEncrypted]).toEqual([true, null, 'encryption-removed', false]);
  }, 30000);

  it('4: the version chosen on the conflict screen survives the next save', async () => {
    await boot(); await act(() => s.createNewPlan('LOCAL', 'same passphrase')); await settle();
    conflict = await remoteVault('CHOSEN', 'same passphrase');
    await act(() => VS.resolveConflict('vault 2.enc', [])); await settle();
    if (s.plan) await attempt(() => s.savePlan({ ...s.plan, title: s.plan.title + ' +edit' }));
    await settle();
    expect(await opens('same passphrase')).toMatch(/^CHOSEN/);
  }, 30000);

  describe('4: a conflict settled while the binder is open', () => {
    const yes = vi.fn(async () => true), no = vi.fn(async () => false);
    beforeEach(async () => {
      yes.mockClear(); no.mockClear();
      await boot(); await act(() => s.createNewPlan('LOCAL', 'same passphrase'));
    });
    const failToSave = async () => {
      disk.failWrite = { reason: 'other', message: 'No space left on device' };
      await attempt(() => s.savePlan({ ...s.plan, title: 'UNSAVED' }));
      disk.failWrite = null;
    };

    it('shows the version chosen, without asking when nothing is unsaved', async () => {
      conflict = await remoteVault('CHOSEN', 'same passphrase');
      await act(() => s.resolveVaultConflict('vault 2.enc', [], yes));
      expect([s.plan.title, s.isLocked]).toEqual(['CHOSEN', false]);
      expect(yes).not.toHaveBeenCalled();
      await act(() => s.savePlan({ ...s.plan, title: 'CHOSEN +edit' }));
      expect(await opens('same passphrase')).toBe('CHOSEN +edit');
    }, 30000);

    it('locks and says why when the version chosen will not open', async () => {
      conflict = await remoteVault('CHOSEN', 'other passphrase');
      await act(() => s.resolveVaultConflict('vault 2.enc', [], yes));
      expect([s.isLocked, s.plan, s.lockReason]).toEqual([true, null, 'cannot-open']);
      expect(await opens('other passphrase')).toBe('CHOSEN');
    }, 30000);

    it('keeps unsaved edits when the current version is kept, and they can then be saved', async () => {
      await failToSave(); conflict = disk.bytes;
      await act(() => s.resolveVaultConflict('vault.enc', ['vault 2.enc'], no));
      expect(no).not.toHaveBeenCalled();
      expect([s.plan.title, s.hasUnsavedChanges]).toEqual(['UNSAVED', true]);
      await act(() => s.retrySave());
      expect(await opens('same passphrase')).toBe('UNSAVED');
    }, 30000);

    it('changes nothing if the user will not give up unsaved edits', async () => {
      await failToSave(); conflict = await remoteVault('CHOSEN', 'same passphrase');
      let resolved: any;
      await act(async () => { resolved = await s.resolveVaultConflict('vault 2.enc', [], no); });
      expect([resolved, s.plan.title, s.hasUnsavedChanges]).toEqual([false, 'UNSAVED', true]);
      expect(await opens('same passphrase')).toBe('LOCAL');
    }, 30000);

    it.each(['a different', 'an identical'])('drops unsaved edits once the user agrees, for %s file', async (kind) => {
      await failToSave(); conflict = kind === 'an identical' ? disk.bytes : await remoteVault('LOCAL', 'same passphrase');
      await act(() => s.resolveVaultConflict('vault 2.enc', [], yes));
      expect(yes).toHaveBeenCalledTimes(1);
      expect([s.plan.title, s.hasUnsavedChanges]).toEqual(['LOCAL', false]);
    }, 30000);

    it('asks about edits held from before locking too', async () => {
      disk.failWrite = { reason: 'other', message: 'full' };
      await attempt(() => s.savePlan({ ...s.plan, title: 'UNSAVED' }));
      act(() => s.lock()); await settle(); disk.failWrite = null;
      conflict = await remoteVault('CHOSEN', 'same passphrase');
      await act(() => s.resolveVaultConflict('vault 2.enc', [], yes));
      expect(yes).toHaveBeenCalledTimes(1);
      await act(() => s.unlock('same passphrase'));
      expect(s.plan.title).toBe('CHOSEN');
    }, 30000);

    it('finishes a save already under way before the file is swapped', async () => {
      conflict = await remoteVault('CHOSEN', 'same passphrase');
      await act(async () => { await Promise.all([
        s.savePlan({ ...s.plan, title: 'IN PROGRESS' }), s.resolveVaultConflict('vault 2.enc', [], yes),
      ]); });
      expect(s.plan.title).toBe('CHOSEN');
      expect(await opens('same passphrase')).toBe('CHOSEN');
    }, 30000);
  });

  describe('Delete All Data', () => {
    beforeEach(async () => { await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase')); });

    it('includes a save still under way, and goes back to the create screen', async () => {
      await act(async () => { await Promise.all([s.savePlan({ ...s.plan, title: 'LATEST' }), s.resetPlan()]); });
      expect(disk.bytes).toHaveLength(0);
      expect([s.plan, s.isLocked, s.isFirstRun, s.isEncrypted]).toEqual([null, true, true, false]);
      await act(() => s.createNewPlan('NEW', 'new passphrase'));
      expect(await opens('new passphrase')).toBe('NEW');
    }, 30000);

    it('never deletes changes from another device that this Mac has not seen', async () => {
      const theirs = disk.bytes = await remoteVault('THEIRS', 'old passphrase');
      expect(await attempt(() => s.resetPlan())).toBeInstanceOf(VS.VaultStaleError);
      expect(disk.bytes).toBe(theirs);
      expect([s.plan.title, s.staleWrite]).toEqual(['ORIG', 'changed']);
    }, 30000);

    it('leaves the binder open when it fails', async () => {
      disk.failWrite = { reason: 'other', message: 'full' };
      expect(await attempt(() => s.resetPlan())).toBeTruthy();
      expect([s.plan.title, s.isLocked]).toEqual(['ORIG', false]);
    }, 30000);
  });

  it('5: a failed disk write reaches the user', async () => {
    await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase')); await settle();
    disk.failWrite = 'No space left on device';
    const e = await attempt(() => s.savePlan({ ...s.plan, title: 'EDITED' })); await settle();
    expect(e ?? s.error).toBeTruthy();
  }, 30000);

  describe('5: an edit that could not be written', () => {
    const FULL = { reason: 'other', message: 'No space left on device' };
    beforeEach(async () => {
      await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase'));
      disk.failWrite = FULL;
      const e = await attempt(() => s.savePlan({ ...s.plan, title: 'EDITED' }));
      expect(e).toBeInstanceOf(VS.UnsavedChangesError);
      expect(e.message).toContain('No space left on device');
    });

    it('stays in the binder, marked unsaved, until a retry works', async () => {
      expect([s.plan.title, s.hasUnsavedChanges]).toEqual(['EDITED', true]);
      expect(await attempt(() => s.retrySave())).toBeTruthy();
      expect(s.hasUnsavedChanges).toBe(true);

      disk.failWrite = null;
      await act(() => s.retrySave());
      expect(s.hasUnsavedChanges).toBe(false);
      expect(await opens('old passphrase')).toBe('EDITED');
    }, 30000);

    it('is saved along with the next edit', async () => {
      disk.failWrite = null;
      await act(() => s.savePlan({ ...s.plan, lastPdfExport: 'LATER' }));
      const saved = await openDisk('old passphrase');
      expect([saved.title, saved.lastPdfExport, s.hasUnsavedChanges]).toEqual(['EDITED', 'LATER', false]);
    }, 30000);

    it('is written on locking if that works by then', async () => {
      disk.failWrite = null;
      act(() => s.lock()); await settle();
      expect(await opens('old passphrase')).toBe('EDITED');
      expect([s.isLocked, s.hasUnsavedChanges]).toEqual([true, false]);
    }, 30000);

    it('is held through locking, even with the folder gone, and saved after unlocking', async () => {
      disk.failRead = { reason: 'folder-missing', message: 'gone' };
      act(() => s.lock()); await settle();
      expect([s.plan, s.isFirstRun, s.isEncrypted, s.hasUnsavedChanges]).toEqual([null, false, true, true]);
      expect(await attempt(() => s.unlock('wrong passphrase'))).toBeTruthy();
      expect(s.hasUnsavedChanges).toBe(true);

      await act(() => s.unlock('old passphrase')); await settle();
      expect([s.plan.title, s.hasUnsavedChanges]).toEqual(['EDITED', true]);
      disk.failWrite = null; disk.failRead = null;
      await act(() => s.retrySave());
      expect(await opens('old passphrase')).toBe('EDITED');
    }, 30000);

    it('can be discarded from the start screen, which goes back to the vault on disk', async () => {
      act(() => s.lock()); await settle();
      await act(() => s.discardHeldChanges());
      expect(s.hasUnsavedChanges).toBe(false);
      disk.failWrite = null;
      await act(() => s.unlock('old passphrase'));
      expect(s.plan.title).toBe('ORIG');
    }, 30000);

    it('never overwrites a change made elsewhere, before or after locking', async () => {
      const theirs = disk.bytes = await remoteVault('THEIRS', 'old passphrase');
      disk.failWrite = null;
      expect(await attempt(() => s.retrySave())).toBeInstanceOf(VS.VaultStaleError);
      expect([s.staleWrite, s.hasUnsavedChanges]).toEqual(['changed', true]);

      act(() => s.lock()); await settle();
      expect(s.hasUnsavedChanges).toBe(true);
      await act(() => s.unlock('old passphrase')); await settle();
      expect([s.plan.title, s.staleWrite]).toEqual(['EDITED', 'changed']);
      expect(disk.bytes).toBe(theirs);

      await act(() => s.reloadVaultAfterStaleWrite());
      expect([s.plan.title, s.hasUnsavedChanges]).toEqual(['THEIRS', false]);
    }, 30000);
  });

  it('5: an edit still saving when the binder locks is held if the save fails or is refused', async () => {
    await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase'));
    disk.bytes = await remoteVault('THEIRS', 'old passphrase');
    await act(async () => { const p = s.savePlan({ ...s.plan, title: 'EDITED' }).catch(() => {}); s.lock(); await p; }); await settle();
    expect([s.isLocked, s.hasUnsavedChanges]).toEqual([true, true]);
    await act(() => s.unlock('old passphrase')); await settle();
    expect([s.plan.title, s.staleWrite]).toEqual(['EDITED', 'changed']);
    expect(await opens('old passphrase')).toBe('THEIRS');
  }, 30000);

  it('5: a restore that could not be written leaves the binder as it was', async () => {
    await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase'));
    disk.failWrite = 'No space left on device';
    expect(await attempt(() => s.savePlan(S.createEmptyPlan('Restored', true), undefined, undefined, undefined, { keepIfNotSaved: false }))).toBeTruthy();
    expect([s.plan.title, s.hasUnsavedChanges]).toEqual(['ORIG', false]);
  }, 30000);

  it('5b: after a passphrase change that failed, the old passphrase still saves and opens the vault', async () => {
    await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase')); await settle();
    disk.failWrite = 'No space left on device';
    await attempt(() => s.changePassphrase('old passphrase', 'new passphrase'));
    disk.failWrite = null;
    await act(() => s.savePlan({ ...s.plan, title: 'LATER' }));
    const saved = await openDisk('old passphrase');
    expect(saved.title).toBe('LATER');
    expect(saved.auditLogs.map((log: any) => log.action)).not.toContain('system_change_passphrase');
  }, 30000);

  it('5b: a passphrase change that was not written is not reported as done', async () => {
    await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase')); await settle();
    disk.failWrite = 'No space left on device';
    const e = await attempt(() => s.changePassphrase('old passphrase', 'new passphrase')); await settle();
    expect(e ?? s.error).toBeTruthy();
  }, 30000);

  it('8: turning on encryption does not overwrite changes from another device', async () => {
    await boot(); await act(() => s.createNewPlan('LOCAL')); await settle();
    const theirs = disk.bytes = await remoteVault('REMOTE EDIT', 'their passphrase');
    expect(await attempt(() => s.addEncryption('new passphrase'))).toBeTruthy();
    expect(disk.bytes).toBe(theirs);
    expect(s.staleWrite).toBe('changed');
    expect(s.isEncrypted).toBe(false);
  }, 30000);

  it('8: upgrading vault security does not overwrite changes from another device', async () => {
    await boot(); disk.bytes = await remoteVault('LOCAL', 'same passphrase'); cleanup(); await boot();
    await act(() => s.unlock('same passphrase')); await settle();
    disk.bytes = await remoteVault('REMOTE EDIT', 'same passphrase');
    expect(await attempt(() => s.upgradeVaultSecurity())).toBeTruthy();
    expect(await opens('same passphrase')).toBe('REMOTE EDIT');
    expect(s.vaultIterations).toBe(100000);
  }, 30000);

  it('8: a passphrase change keeps the edits saved just before and after it', async () => {
    await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase')); await settle();
    await act(() => Promise.all([
      s.savePlan({ ...s.plan, title: 'BEFORE' }),
      s.changePassphrase('old passphrase', 'new passphrase'),
      s.savePlan({ ...s.plan, lastPdfExport: 'AFTER' }),
    ]));
    const saved = await openDisk('new passphrase');
    expect([saved.title, saved.lastPdfExport]).toEqual(['BEFORE', 'AFTER']);
    expect(s.plan.title).toBe('BEFORE');
  }, 30000);

  it('8: changing the passphrase does not overwrite changes from another device', async () => {
    await boot(); await act(() => s.createNewPlan('LOCAL', 'old passphrase')); await settle();
    disk.bytes = await remoteVault('REMOTE EDIT', 'old passphrase'); disk.mtime = 77;
    await attempt(() => s.changePassphrase('old passphrase', 'new passphrase')); await settle();
    expect(await opens('old passphrase') ?? await opens('new passphrase')).toBe('REMOTE EDIT');
  }, 30000);

  it('9: a backup of an encrypted binder restores into an unencrypted one', async () => {
    await boot(); await act(() => s.createNewPlan('PLAIN')); await settle();
    expect(await attempt(() => s.savePlan(S.createEmptyPlan('Restored', true)))).toBeUndefined();
  }, 30000);

  it('9: the binder stays unencrypted after that restore, and later saves still work', async () => {
    await boot(); await act(() => s.createNewPlan('PLAIN')); await settle();
    await attempt(() => s.savePlan(S.createEmptyPlan('Restored', true))); await settle();
    expect(disk.bytes![1]).toBe(0);
    expect(s.plan.isEncrypted).toBe(false);
    expect(await attempt(() => s.savePlan({ ...s.plan, title: 'Later' }))).toBeUndefined(); await settle();
    expect(JSON.parse(new TextDecoder().decode(disk.bytes!.slice(2))).title).toBe('Later');
  }, 30000);

  it('10: an edit saved just before locking is kept', async () => {
    await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase')); await settle();
    await act(async () => { const p = s.savePlan({ ...s.plan, title: 'EDITED' }).catch(() => {}); s.lock(); await p; }); await settle();
    expect(await opens('old passphrase')).toBe('EDITED');
  }, 30000);

  it('11: a reload that finishes after locking does not bring the binder or its key back', async () => {
    await boot(); await act(() => s.createNewPlan('MINE', 'old passphrase')); await settle();
    disk.bytes = await remoteVault('THEIRS', 'old passphrase');
    let finish = () => {};
    disk.readGate = new Promise<void>(r => { finish = r; });
    await act(async () => {
      const reload = s.reloadVaultAfterStaleWrite(); await real(20);
      s.lock(); finish(); await reload;
    });
    expect(s.isLocked).toBe(true);
    expect(s.plan).toBeNull();
    expect(s.vaultIterations).toBeNull();
    expect(await attempt(() => s.savePlan(S.createEmptyPlan('X', true)))).toBeTruthy();
    expect(await opens('old passphrase')).toBe('THEIRS');
  }, 30000);

  it('11: a save that finishes after locking does not put the decrypted binder back in memory', async () => {
    await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase')); await settle();
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    const spy = vi.spyOn(crypto.subtle, 'encrypt').mockImplementation(async (...a: any[]) => { const r = await (encrypt as any)(...a); s.lock(); return r; });
    await attempt(() => s.savePlan({ ...s.plan, title: 'EDITED' })); spy.mockRestore(); await settle();
    expect(s.isLocked).toBe(true);
    expect(s.plan).toBeNull();
  }, 30000);

  it('12: unlocking alone does not rewrite the vault', async () => {
    await boot(); disk.bytes = await remoteVault('V', 'correct horse'); disk.mtime = 10; cleanup(); await boot();
    await act(() => s.unlock('correct horse')); await settle();
    expect(disk.mtime).toBe(10);
  }, 30000);

  it('12: the unlock is logged with the first real edit, even if the vault was reloaded in between', async () => {
    await boot(); disk.bytes = await remoteVault('V', 'correct horse'); cleanup(); await boot();
    await act(() => s.unlock('correct horse'));
    disk.bytes = await remoteVault('THEIRS', 'correct horse');
    await act(() => s.reloadVaultAfterStaleWrite());
    await act(() => s.savePlan({ ...s.plan, title: 'EDITED' }, 'user_update', 'Edited'));
    await act(() => s.savePlan({ ...s.plan, title: 'AGAIN' }, 'user_update', 'Edited'));
    const saved = await openDisk('correct horse');
    expect(saved.auditLogs.map((log: any) => log.action)).toEqual(['unlock', 'user_update', 'user_update']);
  }, 30000);

  describe('7: closing the window', () => {
    const confirmLoss = vi.fn();
    const close = async () => { let r: any; await act(async () => { r = await s.prepareToClose(confirmLoss); }); return r; };
    beforeEach(async () => {
      confirmLoss.mockReset();
      await boot(); await act(() => s.createNewPlan('ORIG', 'old passphrase'));
    });

    it('waits for a save in progress', async () => {
      let closed: any;
      await act(async () => { void s.savePlan({ ...s.plan, title: 'EDITED' }); closed = await s.prepareToClose(confirmLoss); });
      expect(closed).toBe(true);
      expect(await opens('old passphrase')).toBe('EDITED');
      expect(confirmLoss).not.toHaveBeenCalled();
    }, 30000);

    it.each([false, true])('asks before losing an edit whose save fails, and does as told (%s)', async (answer) => {
      disk.failWrite = { reason: 'other', message: 'No space left on device' };
      confirmLoss.mockResolvedValue(answer);
      let closed: any;
      await act(async () => { s.savePlan({ ...s.plan, title: 'EDITED' }).catch(() => {}); closed = await s.prepareToClose(confirmLoss); });
      expect(closed).toBe(answer);
      expect(confirmLoss).toHaveBeenCalledExactlyOnceWith('No space left on device');
      expect([s.plan.title, s.hasUnsavedChanges]).toEqual(['EDITED', true]);
    }, 30000);

    it.each([false, true])('saves an edit that failed earlier if it can be by now (locked: %s)', async (locked) => {
      disk.failWrite = { reason: 'other', message: 'No space left on device' };
      await attempt(() => s.savePlan({ ...s.plan, title: 'EDITED' }));
      if (locked) { act(() => s.lock()); await settle(); }
      expect(s.hasUnsavedChanges).toBe(true);
      disk.failWrite = null;
      expect(await close()).toBe(true);
      expect(await opens('old passphrase')).toBe('EDITED');
      expect(s.hasUnsavedChanges).toBe(false);
      expect(confirmLoss).not.toHaveBeenCalled();
    }, 30000);

    it('asks before losing an edit held after locking, and goes on holding it', async () => {
      disk.failWrite = { reason: 'other', message: 'No space left on device' };
      await attempt(() => s.savePlan({ ...s.plan, title: 'EDITED' }));
      act(() => s.lock()); await settle();
      confirmLoss.mockResolvedValue(false);
      expect(await close()).toBe(false);
      disk.failWrite = null;
      await act(() => s.unlock('old passphrase')); await settle();
      expect(s.plan.title).toBe('EDITED');
      expect(await opens('old passphrase')).toBe('EDITED');
    }, 30000);

    it('never overwrites a change made elsewhere', async () => {
      disk.failWrite = { reason: 'other', message: 'No space left on device' };
      await attempt(() => s.savePlan({ ...s.plan, title: 'EDITED' }));
      const theirs = disk.bytes = await remoteVault('THEIRS', 'old passphrase');
      disk.failWrite = null;
      confirmLoss.mockResolvedValue(false);
      expect(await close()).toBe(false);
      expect(confirmLoss).toHaveBeenCalledOnce();
      expect(disk.bytes).toBe(theirs);
    }, 30000);

    it('stays open when the save it waited for is refused, then closes when asked again', async () => {
      disk.bytes = await remoteVault('THEIRS', 'old passphrase');
      let closed: any;
      await act(async () => { s.savePlan({ ...s.plan, title: 'EDITED' }).catch(() => {}); closed = await s.prepareToClose(confirmLoss); });
      expect([closed, s.staleWrite]).toEqual([false, 'changed']);
      expect(await close()).toBe(true);
    }, 30000);
  });

  it("13: only the open binder's own passphrase counts as the current one", async () => {
    await boot(); await act(() => s.createNewPlan('MINE', 'old one')); await settle();
    expect(s.isCurrentPassphrase('old one')).toBe(true);
    expect(s.isCurrentPassphrase('another')).toBe(false);

    await act(() => s.changePassphrase('old one', 'maple harbor lantern')); await settle();
    expect(s.isCurrentPassphrase('old one')).toBe(false);
    expect(s.isCurrentPassphrase('maple harbor lantern')).toBe(true);

    await act(async () => s.lock());
    expect(s.isCurrentPassphrase('maple harbor lantern')).toBe(false);
  }, 30000);

  describe('low: a passphrase typed with composed or separate accents', () => {
    const composed = 'caf\u00e9 \u1ec7 cr\u00e8me';
    const separate = composed.normalize('NFD');

    it.each([['composed', composed, separate], ['separate', separate, composed]])('opens a vault made with the %s form from the other', async (_, made, typed) => {
      disk.bytes = null;
      await boot();
      disk.bytes = await remoteVault('ACCENTS', made);
      await act(() => s.refreshFirstRunStatus());
      expect(await attempt(() => s.unlock('cafe e creme'))).toBeTruthy();
      expect(await attempt(() => s.unlock(typed))).toBeUndefined();
      expect(s.plan.title).toBe('ACCENTS');
      expect(s.isCurrentPassphrase(made) && s.isCurrentPassphrase(typed)).toBe(true);

      // The vault keeps the passphrase it was made with, so nobody else is locked out.
      await act(() => s.savePlan({ ...s.plan, title: 'EDITED' }, 'user_update', 'x')); await settle();
      expect(await opens(made)).toBe('EDITED');
      expect(await attempt(() => s.changePassphrase(typed, 'maple harbor lantern'))).toBeUndefined();
    }, 30000);

    it('always makes a new vault with the composed form, even from a mixture', async () => {
      await boot(); await act(() => s.createNewPlan('NEW', '\u00ea\u0323 maple harbor')); await settle();
      expect(await opens('\u1ec7 maple harbor')).toBe('NEW');
      await act(() => s.changePassphrase('\u1ec7 maple harbor', separate)); await settle();
      expect(await opens(composed)).toBe('NEW');
    }, 30000);
  });

  describe('low: a vault swapped while the app was closed', () => {
    it('warns when an encrypted vault is no longer encrypted, until it is opened all the same', async () => {
      await boot(); await act(() => s.createNewPlan('MINE', 'old passphrase')); await settle();
      const mine = disk.bytes;
      await VS.waitForVaultQueue(); cleanup();

      disk.bytes = new Uint8Array([1, 0, ...new TextEncoder().encode(JSON.stringify(S.createEmptyPlan('SWAPPED', false)))]);
      await boot();
      expect(s.lockReason).toBe('encryption-removed');

      // Put right again, the warning goes.
      const swapped = disk.bytes; disk.bytes = mine;
      await act(() => s.refreshFirstRunStatus());
      expect(s.lockReason).toBeNull();

      disk.bytes = swapped;
      await act(() => s.refreshFirstRunStatus());
      await act(() => s.unlock()); await settle();
      await act(async () => s.lock()); cleanup();
      await boot();
      expect(s.lockReason).toBeNull();
    }, 30000);

    it('says nothing about a vault this Mac has not opened before', async () => {
      await boot();
      disk.bytes = await remoteVault('THEIRS', 'their passphrase');
      await act(() => s.refreshFirstRunStatus());
      expect(s.lockReason).toBeNull();
    }, 30000);
  });

  it('14: values in an existing audit log are gone once it is opened, and from disk with the next save', async () => {
    await boot();
    const log = {
      id: 'l1', action: 'user_update', details: 'Saved', timestamp: '2026-01-02T03:04:05.000Z',
      changes: [
        "securityRecovery.backupCodes: 'OLD-1111' -> 'NEW-2222'",
        "access.twoFANotes: 'line one\nit's: 'x' -> 'y'' -> ''",
        'contacts: 1 -> 2 items', 'Financial: 2 high-sensitivity items excluded', '...and 3 more changes',
      ],
    };
    const key = await C.createVaultKey('old passphrase', 100000);
    disk.bytes = VS.packEncrypted(await C.encryptPlanWithKey({ ...S.createEmptyPlan('OLD LOG', true), auditLogs: [log] }, key));
    const before = disk.bytes;
    await act(() => s.refreshFirstRunStatus());
    await act(() => s.unlock('old passphrase')); await settle();

    const stripped = {
      ...log,
      changes: [
        'securityRecovery.backupCodes: Value changed', 'access.twoFANotes: Value changed',
        'contacts: 1 -> 2 items', 'Financial: 2 high-sensitivity items excluded', '...and 3 more changes',
      ],
    };
    expect(s.plan.auditLogs[0]).toEqual(stripped);
    expect(disk.bytes).toBe(before);

    await act(() => s.savePlan({ ...s.plan, title: 'EDITED' }, 'user_update', 'x')); await settle();
    expect((await openDisk('old passphrase')).auditLogs[0]).toEqual(stripped);
  }, 30000);

  it('7: the window is allowed to close', async () => {
    const { readFileSync } = await import('node:fs');
    const { permissions } = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8'));
    expect(permissions).toContain('core:window:allow-destroy');
  });
});
