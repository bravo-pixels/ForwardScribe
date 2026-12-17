import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';
import { useLanguage } from '~/lib/language-context';
import type { VaultReadProblem } from '~/lib/vault-storage';

// Long enough to show the retry did something; a read that takes longer carries on and
// moves past this screen by itself when it finishes.
const RETRY_BUSY_MAX_MS = 5000;

const REASONS = {
  'folder-missing': 'folderMissing',
  'not-downloaded': 'notDownloaded',
  'no-permission': 'noPermission',
  slow: 'slow',
  other: 'other',
} as const satisfies Record<VaultReadProblem['reason'], string>;

interface VaultReadProblemScreenProps {
  problem: VaultReadProblem;
  vaultDir: string | null;
  onRetry: () => Promise<void>;
  onChooseFolder: () => void;
}

// Shown in place of the unlock and create forms when the vault couldn't be read, so an
// unreadable vault is never mistaken for a first run.
export function VaultReadProblemScreen({ problem, vaultDir, onRetry, onChooseFolder }: VaultReadProblemScreenProps) {
  const { t } = useLanguage();
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    setRetrying(true);
    await Promise.race([onRetry(), new Promise((resolve) => setTimeout(resolve, RETRY_BUSY_MAX_MS))]);
    setRetrying(false);
  };

  return (
    <div className="space-y-4" role="alert">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-6 h-6 text-yellow-600 dark:text-yellow-400 flex-shrink-0" />
        <div className="space-y-2">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">{t('vaultReadProblem.title')}</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">{t('vaultReadProblem.description')}</p>
        </div>
      </div>

      <div className="p-3 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
        {t(`vaultReadProblem.reasons.${REASONS[problem.reason]}`)}
      </div>

      {vaultDir && (
        <div className="p-3 bg-gray-50 dark:bg-gray-900 rounded-lg">
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('vaultReadProblem.folderLabel')}</p>
          <p className="text-sm text-gray-900 dark:text-gray-100 font-mono break-all">{vaultDir}</p>
        </div>
      )}

      {problem.message && (
        <p className="text-xs text-gray-500 dark:text-gray-400 break-words">
          {t('vaultReadProblem.detailsLabel')} {problem.message}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Button type="button" onClick={handleRetry} disabled={retrying}>
          {retrying ? t('vaultReadProblem.retrying') : t('vaultReadProblem.retry')}
        </Button>
        <Button type="button" variant="secondary" onClick={onChooseFolder}>
          {t('vaultReadProblem.chooseFolder')}
        </Button>
      </div>

      <details className="p-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-sm text-gray-700 dark:text-gray-300">
        <summary className="cursor-pointer font-medium">{t('vaultReadProblem.stillStuckTitle')}</summary>
        <p className="mt-2">{t('vaultReadProblem.stillStuckIntro')}</p>
        <ul className="mt-2 list-disc pl-5 space-y-1">
          <li>{t('help.sections.faq.decryptFailureCopy1')}</li>
          <li>{t('help.sections.faq.decryptFailureCopy2')}</li>
          <li>{t('help.sections.faq.decryptFailureCopy3')}</li>
          <li>{t('help.sections.faq.decryptFailureCopy4')}</li>
          <li>{t('help.sections.faq.decryptFailureCopy5')}</li>
        </ul>
      </details>
    </div>
  );
}
