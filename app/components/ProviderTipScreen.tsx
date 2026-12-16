import { useLanguage } from '~/lib/language-context';
import { Button } from './Button';

const INSTRUCTIONS_KEY: Record<string, string> = {
  'iCloud Drive': 'providerTip.instructionsICloud',
  Dropbox: 'providerTip.instructionsDropbox',
  'Google Drive': 'providerTip.instructionsGoogleDrive',
  OneDrive: 'providerTip.instructionsOneDrive',
};

interface ProviderTipScreenProps {
  providerName: string;
  vaultPath: string;
  onContinue: () => void;
}

// One-time screen shown after picking a detected provider (never for "Somewhere
// else" — custom folders are the user's own setup, they know how to share it).
// Whether this has already been shown is tracked in settings.json so it doesn't
// reappear on every launch, only once per provider choice.
export function ProviderTipScreen({ providerName, vaultPath, onContinue }: ProviderTipScreenProps) {
  const { t } = useLanguage();
  const instructionsKey = INSTRUCTIONS_KEY[providerName];

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8 space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">
          {t('providerTip.titlePrefix')} {providerName}.
        </h2>
      </div>

      <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
        <p className="text-xs text-gray-500 dark:text-gray-400">{t('providerTip.vaultLocationLabel')}</p>
        <p className="text-sm text-gray-900 dark:text-gray-100 font-mono break-all mt-1">{vaultPath}</p>
      </div>

      {instructionsKey && (
        <div className="space-y-2">
          <p className="text-sm text-gray-600 dark:text-gray-400">{t('providerTip.shareIntro')}</p>
          <p className="text-sm text-gray-900 dark:text-gray-100">{t(instructionsKey)}</p>
        </div>
      )}

      <Button className="w-full" onClick={onContinue}>
        {t('providerTip.continueButton')}
      </Button>
    </div>
  );
}
