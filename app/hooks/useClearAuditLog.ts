import { useLanguage } from '~/lib/language-context';
import { confirmAction } from '~/lib/confirm-action';
import { usePlanUpdater } from '~/hooks/usePlanUpdater';
import type { Plan } from '~/types';

// Shared "Clear All Entries" logic for the two places it's offered: the Audit
// Log page and Settings -> Preferences -> Audit Log Retention.
export function useClearAuditLog(plan: Plan | null) {
  const { t } = useLanguage();
  const { updatePlan } = usePlanUpdater();

  const clearAuditLog = async () => {
    if (!plan?.auditLogs || plan.auditLogs.length === 0) return;
    if (!(await confirmAction(t('auditLog.clearConfirm')))) return;
    await updatePlan({ ...plan, auditLogs: [] }, t('auditLog.clearedSuccess'), 'audit_log_cleared', t('auditLog.clearedDetails'));
  };

  return { clearAuditLog };
}
