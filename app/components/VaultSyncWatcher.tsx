import { useEffect, useRef } from 'react';
import { useSession } from '~/lib/session-context';
import { useToast } from '~/lib/toast-context';
import { useLanguage } from '~/lib/language-context';

// Non-visual: shows the "vault refreshed" toast whenever session-context silently
// reloads the vault after detecting an external change (from any sync provider)
// on window focus.
export function VaultSyncWatcher() {
  const { vaultRefreshedAt } = useSession();
  const { showToast } = useToast();
  const { t } = useLanguage();
  const lastSeen = useRef<number | null>(null);

  useEffect(() => {
    if (vaultRefreshedAt === null || vaultRefreshedAt === lastSeen.current) return;
    lastSeen.current = vaultRefreshedAt;
    showToast(t('vaultSync.refreshedBanner'), 'info');
  }, [vaultRefreshedAt, showToast, t]);

  return null;
}
