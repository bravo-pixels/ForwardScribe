import { useLanguage } from '~/lib/language-context';

// The message decryptPlanRaw throws in crypto.ts. AES-GCM fails the same way for a wrong
// passphrase and a damaged file, so the app can't tell which one happened.
// tests/unit/components/DecryptFailureHelp.test.tsx checks this against the real error.
const DECRYPT_FAILURE_MESSAGE = 'Incorrect passphrase or corrupted data';

export function DecryptFailureGuidance() {
  const { t } = useLanguage();

  return (
    <div className="space-y-2">
      <p>{t('help.sections.faq.decryptFailureIntro')}</p>
      <p>
        <strong>{t('help.sections.faq.decryptFailureCheckTitle')}</strong> {t('help.sections.faq.decryptFailureCheck')}
      </p>
      <p>
        <strong>{t('help.sections.faq.decryptFailureCausesTitle')}</strong> {t('help.sections.faq.decryptFailureCauses')}
      </p>
      <p>
        <strong>{t('help.sections.faq.decryptFailureRepairTitle')}</strong> {t('help.sections.faq.decryptFailureRepair')}
      </p>
      <ul className="list-disc pl-5 space-y-1">
        <li>{t('help.sections.faq.decryptFailureCopy1')}</li>
        <li>{t('help.sections.faq.decryptFailureCopy2')}</li>
        <li>{t('help.sections.faq.decryptFailureCopy3')}</li>
        <li>{t('help.sections.faq.decryptFailureCopy4')}</li>
        <li>{t('help.sections.faq.decryptFailureCopy5')}</li>
      </ul>
      <p>{t('help.sections.faq.decryptFailureKeep')}</p>
    </div>
  );
}

// Shown under the error itself, because the Help page can't be reached while the vault
// is locked, which is exactly when someone is most likely to see this message.
export function DecryptFailureHelp({ message }: { message: string | null | undefined }) {
  const { t } = useLanguage();

  if (message !== DECRYPT_FAILURE_MESSAGE) return null;

  return (
    <details className="p-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-sm text-gray-700 dark:text-gray-300">
      <summary className="cursor-pointer font-medium">{t('help.sections.faq.decryptFailureSummary')}</summary>
      <div className="mt-2">
        <DecryptFailureGuidance />
      </div>
    </details>
  );
}
