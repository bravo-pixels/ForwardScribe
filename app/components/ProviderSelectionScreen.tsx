import { useEffect, useState } from 'react';
import { useLanguage } from '~/lib/language-context';
import { detectProviders, type DetectedProvider } from '~/lib/vault-storage';
import { Button } from './Button';

const CUSTOM = 'custom' as const;

// The four providers Phase 9 knows how to detect, in the preference order the
// backend returns them. Shown even when undetected (grayed out, with a hint),
// per the PLAN.md Phase 9 mockup — detect_providers only returns what it found,
// so the full set lives here on the frontend.
const KNOWN_PROVIDERS: { name: string; hintKey: string }[] = [
  { name: 'iCloud Drive', hintKey: 'providerSelection.hintICloud' },
  { name: 'Dropbox', hintKey: 'providerSelection.hintDropbox' },
  { name: 'Google Drive', hintKey: 'providerSelection.hintGoogleDrive' },
  { name: 'OneDrive', hintKey: 'providerSelection.hintOneDrive' },
];

interface ProviderSelectionScreenProps {
  onSelectProvider: (provider: DetectedProvider) => void;
  onSelectCustom: () => void;
  busy?: boolean;
  error?: string;
}

export function ProviderSelectionScreen({
  onSelectProvider,
  onSelectCustom,
  busy = false,
  error,
}: ProviderSelectionScreenProps) {
  const { t } = useLanguage();
  const [detected, setDetected] = useState<DetectedProvider[] | null>(null);
  const [detectError, setDetectError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    detectProviders()
      .then((providers) => {
        if (!cancelled) setDetected(providers);
      })
      .catch((err) => {
        console.error('Failed to detect sync providers:', err);
        if (!cancelled) {
          setDetected([]);
          setDetectError(t('providerSelection.errorGeneric'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  const findDetected = (name: string) => detected?.find((p) => p.name === name);

  const handleContinue = () => {
    if (!selected) return;
    if (selected === CUSTOM) {
      onSelectCustom();
      return;
    }
    const provider = findDetected(selected);
    if (provider) onSelectProvider(provider);
  };

  if (detected === null) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8 space-y-4">
        <p className="text-sm text-gray-600 dark:text-gray-400">{t('providerSelection.loading')}</p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8 space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">
          {t('providerSelection.title')}
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">{t('providerSelection.description')}</p>
      </div>

      {detectError && (
        <div className="p-3 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
          {detectError}
        </div>
      )}

      <div className="space-y-2">
        {KNOWN_PROVIDERS.map(({ name, hintKey }) => {
          const provider = findDetected(name);
          const isDetected = !!provider;
          const isSelected = selected === name;
          return (
            <label
              key={name}
              className={`flex items-start gap-3 p-4 border-2 rounded-lg transition-colors ${
                !isDetected
                  ? 'opacity-50 cursor-not-allowed border-gray-200 dark:border-gray-700'
                  : isSelected
                  ? 'cursor-pointer border-blue-500 bg-blue-50 dark:border-blue-500 dark:bg-blue-950'
                  : 'cursor-pointer border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600'
              }`}
            >
              <input
                type="radio"
                name="provider-choice"
                className="mt-1"
                checked={isSelected}
                disabled={!isDetected}
                onChange={() => setSelected(name)}
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  {name}
                  {isDetected && (
                    <span className="ml-2 text-xs font-normal text-green-700 dark:text-green-400">
                      [{t('providerSelection.detected')}]
                    </span>
                  )}
                </p>
                {isDetected ? (
                  provider.note && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 break-all">{provider.note}</p>
                  )
                ) : (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t(hintKey)}</p>
                )}
              </div>
            </label>
          );
        })}

        <label
          className={`flex items-start gap-3 p-4 border-2 rounded-lg cursor-pointer transition-colors ${
            selected === CUSTOM
              ? 'border-blue-500 bg-blue-50 dark:border-blue-500 dark:bg-blue-950'
              : 'border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600'
          }`}
        >
          <input
            type="radio"
            name="provider-choice"
            className="mt-1"
            checked={selected === CUSTOM}
            onChange={() => setSelected(CUSTOM)}
          />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
              {t('providerSelection.somewhereElse')}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {t('providerSelection.somewhereElseHint')}
            </p>
          </div>
        </label>
      </div>

      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <Button className="w-full" onClick={handleContinue} disabled={!selected || busy}>
        {t('providerSelection.continueButton')}
      </Button>
    </div>
  );
}
