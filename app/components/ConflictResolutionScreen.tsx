import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';
import { VAULT_FILENAME, type ConflictFile } from '~/lib/vault-storage';
import { useSession } from '~/lib/session-context';
import { confirmAction } from '~/lib/confirm-action';
import { useLanguage } from '~/lib/language-context';

interface ConflictResolutionScreenProps {
  conflicts: ConflictFile[];
  onResolved: () => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ConflictResolutionScreen({ conflicts, onResolved }: ConflictResolutionScreenProps) {
  const { t } = useLanguage();
  const { hasUnsavedChanges, resolveVaultConflict } = useSession();
  const options = [{ filename: VAULT_FILENAME, mtime: null, size: null } as const, ...conflicts];
  const [selected, setSelected] = useState<string>(conflicts[0]?.filename ?? VAULT_FILENAME);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState('');

  const handleResolve = async () => {
    setResolving(true);
    setError('');

    try {
      const reject = options
        .map((option) => option.filename)
        .filter((filename) => filename !== selected && filename !== VAULT_FILENAME);
      const isResolved = await resolveVaultConflict(selected, reject, async () => await confirmAction(t('conflict.discardConfirm')));
      if (isResolved) onResolved();
      else setResolving(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('conflict.errorGeneric'));
      setResolving(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4 py-8">
      <div className="w-full max-w-2xl bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8 space-y-6">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-8 h-8 text-yellow-600 dark:text-yellow-400 flex-shrink-0" />
          <div>
            <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">{t('conflict.title')}</h1>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">{t('conflict.description')}</p>
          </div>
        </div>

        {hasUnsavedChanges && (
          <div role="alert" className="p-3 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
            {t('conflict.unsavedNote')}
          </div>
        )}

        <div className="space-y-3">
          {options.map((file) => (
            <label
              key={file.filename}
              className={`flex items-start gap-3 p-4 border-2 rounded-lg cursor-pointer transition-colors ${
                selected === file.filename
                  ? 'border-blue-500 bg-blue-50 dark:border-blue-500 dark:bg-blue-950'
                  : 'border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600'
              }`}
            >
              <input
                type="radio"
                name="conflict-choice"
                className="mt-1"
                checked={selected === file.filename}
                onChange={() => setSelected(file.filename)}
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-mono text-gray-900 dark:text-gray-100 break-all">{file.filename}</p>
                {file.filename === VAULT_FILENAME ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('conflict.currentVersion')}</p>
                ) : (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {formatSize(file.size as number)} &middot; {new Date((file.mtime as number) * 1000).toLocaleString()}
                  </p>
                )}
              </div>
            </label>
          ))}
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 dark:bg-red-950 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-400">{error}</div>
        )}

        <Button className="w-full" onClick={handleResolve} disabled={resolving}>
          {resolving ? t('conflict.resolving') : t('conflict.resolveButton')}
        </Button>
      </div>
    </div>
  );
}
