import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';
import { useSession } from '~/lib/session-context';
import { useLanguage } from '~/lib/language-context';
import { useAsyncAction } from '~/hooks/useAsyncAction';

export function UnsavedChangesBanner() {
  const { hasUnsavedChanges, retrySave } = useSession();
  const { t } = useLanguage();
  const retry = useAsyncAction(t('unsavedChanges.retryFailed'));

  if (!hasUnsavedChanges) return null;

  return (
    <div role="alert" className="bg-red-50 dark:bg-red-950 border-t border-red-200 dark:border-red-800 px-4 sm:px-6 lg:px-8 py-2 sm:py-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
        <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
          <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
          <div className="flex-1 min-w-0 text-red-800 dark:text-red-200">
            <p className="text-sm font-medium">{t('unsavedChanges.title')}</p>
            <p className="text-xs mt-1">{t('unsavedChanges.description')}</p>
            {retry.error && <p className="text-xs mt-1 break-words">{retry.error}</p>}
          </div>
        </div>
        <Button variant="danger" onClick={() => retry.run(retrySave)} disabled={retry.busy}>
          {retry.busy ? t('unsavedChanges.saving') : t('unsavedChanges.retry')}
        </Button>
      </div>
    </div>
  );
}
