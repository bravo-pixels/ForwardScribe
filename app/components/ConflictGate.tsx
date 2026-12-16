import { useEffect, useState, useCallback, type ReactNode } from 'react';
import { useSession } from '~/lib/session-context';
import { listConflicts, type ConflictFile } from '~/lib/vault-storage';
import { ConflictResolutionScreen } from './ConflictResolutionScreen';

// Blocks the entire app — including the unlock/setup screens, since we don't yet
// know which version of vault.enc is the "real" one — behind a resolution screen
// whenever the sync provider has left unresolved conflict files (any file starting
// with "vault" that isn't vault.enc — see vault.rs) next to the vault. Checked on
// mount and again on every window focus.
export function ConflictGate({ children }: { children: ReactNode }) {
  const { vaultDirConfigured, isLocked, refreshFirstRunStatus } = useSession();
  const [conflicts, setConflicts] = useState<ConflictFile[] | null>(null);

  const check = useCallback(async () => {
    if (vaultDirConfigured !== true) {
      setConflicts([]);
      return;
    }
    try {
      setConflicts(await listConflicts());
    } catch (err) {
      console.error('Failed to check for sync conflicts:', err);
      setConflicts([]);
    }
  }, [vaultDirConfigured]);

  // The pre-unlock "first run vs. existing vault" check runs once, as soon as a vault
  // directory is chosen - which can land before a conflict here gets resolved, off a
  // vault.enc that didn't exist yet. Re-run it once resolution clears this gate, so a
  // freshly-recovered vault.enc isn't mistaken for a first run. Skipped once unlocked
  // so this can't clobber an active session.
  const handleResolved = useCallback(async () => {
    await check();
    if (isLocked) {
      await refreshFirstRunStatus();
    }
  }, [check, isLocked, refreshFirstRunStatus]);

  useEffect(() => {
    check();
  }, [check]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;

    let unlisten: (() => void) | undefined;
    let cancelled = false;

    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        if (cancelled) return;
        return getCurrentWindow().onFocusChanged(({ payload: focused }) => {
          if (focused) check();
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
        console.error('Failed to register conflict focus-check handler:', err);
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [check]);

  // Still checking on first mount — render nothing rather than flash the app
  // before we know whether it's safe to show it.
  if (conflicts === null) return null;

  if (conflicts.length > 0) {
    return <ConflictResolutionScreen conflicts={conflicts} onResolved={handleResolved} />;
  }

  return <>{children}</>;
}
