import { useLanguage } from '~/lib/language-context';
import { Select } from '~/components/Select';
import type { SensitivityLevel } from '~/types';

interface SensitivitySelectProps {
  value: SensitivityLevel;
  onChange: (value: SensitivityLevel) => void;
}

/**
 * List-entry variant, part 1: the Select-plus-conditional-note control for an
 * entry's add/edit modal. Pair with SensitivityBadge for the list row itself.
 */
export function SensitivitySelect({ value, onChange }: SensitivitySelectProps) {
  const { t } = useLanguage();
  const options = [
    { value: 'normal', label: t('sensitivity.normal') },
    { value: 'high', label: t('sensitivity.high') },
  ];

  return (
    <div>
      <Select
        label={t('sensitivity.label')}
        value={value}
        onChange={(e) => onChange(e.target.value as SensitivityLevel)}
        options={options}
      />
      {value === 'high' && (
        <div className="mt-2 text-sm text-yellow-700 dark:text-yellow-300 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded p-2">
          {t('sensitivity.excludedFromExport')}
        </div>
      )}
    </div>
  );
}

interface SensitivityBadgeProps {
  sensitivity?: SensitivityLevel;
}

/**
 * List-entry variant, part 2: a small badge on flagged entries in the list
 * itself. Deliberately lighter than Documents' grouped-list treatment, since
 * this repeats across many lists (Financial alone has 12).
 */
export function SensitivityBadge({ sensitivity }: SensitivityBadgeProps) {
  const { t } = useLanguage();
  if (sensitivity !== 'high') return null;

  return (
    <span className="flex-shrink-0 whitespace-nowrap text-xs bg-yellow-100 dark:bg-yellow-900 text-yellow-800 dark:text-yellow-200 px-2 py-1 rounded">
      {t('sensitivity.badgeHigh')}
    </span>
  );
}

interface IncludeInExportCheckboxProps {
  id: string;
  sensitivity: SensitivityLevel;
  onChange: (value: SensitivityLevel) => void;
}

/**
 * Standalone-field variant: a plain checkbox beneath a free-text field,
 * for the nine section-level `<field>Sensitivity` fields. Checked means
 * included (sensitivity 'normal'); unchecked means excluded ('high').
 */
export function IncludeInExportCheckbox({ id, sensitivity, onChange }: IncludeInExportCheckboxProps) {
  const { t } = useLanguage();

  return (
    <div className="flex items-start gap-2">
      <input
        type="checkbox"
        id={id}
        checked={sensitivity !== 'high'}
        onChange={(e) => onChange(e.target.checked ? 'normal' : 'high')}
        className="mt-1 h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-400 focus:ring-blue-500"
      />
      <label htmlFor={id} className="text-sm text-gray-700 dark:text-gray-300">
        {t('sensitivity.includeInExport')}
        <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t('sensitivity.includeInExportHelp')}</span>
      </label>
    </div>
  );
}
