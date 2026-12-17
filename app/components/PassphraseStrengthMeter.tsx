import { useLanguage } from '~/lib/language-context';
import { calculatePassphraseStrength, MIN_PASSPHRASE_LENGTH } from '~/lib/passphrase';

const BAR_COLORS = { weak: 'bg-red-500', fair: 'bg-yellow-500', good: 'bg-green-500', strong: 'bg-green-600' };

// Shown under the field wherever a new passphrase is chosen.
export function PassphraseStrengthMeter({ passphrase }: { passphrase: string }) {
  const { t } = useLanguage();
  if (!passphrase) return null;

  const { score, label, problem } = calculatePassphraseStrength(passphrase);
  const hint = problem
    ? t(`passphrase.${problem}`, { min: MIN_PASSPHRASE_LENGTH })
    : score < 4 ? t('passphrase.longerIsStronger') : null;

  return (
    <div className="mt-2">
      <div className="flex items-center gap-2 mb-1">
        <div className="flex-1 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
          <div className={`h-full transition-all ${BAR_COLORS[label]}`} style={{ width: `${(score / 4) * 100}%` }} />
        </div>
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{t(`passphrase.${label}`)}</span>
      </div>
      {hint && <p className="text-xs text-gray-600 dark:text-gray-400 mt-2">{hint}</p>}
    </div>
  );
}
