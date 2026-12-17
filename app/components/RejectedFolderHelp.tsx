import { useState } from 'react';
import { Button } from '~/components/Button';
import { useLanguage } from '~/lib/language-context';
import { openRejectedFolder } from '~/lib/vault-storage';

const heading = 'font-semibold text-gray-900 dark:text-gray-100 mb-2';
const body = 'text-gray-700 dark:text-gray-300';

export function RejectedFolderHelp() {
  const { t } = useLanguage();
  const [openFailed, setOpenFailed] = useState(false);

  const handleOpen = async () => {
    setOpenFailed(false);
    try {
      await openRejectedFolder();
    } catch (err) {
      console.error('Failed to open the rejected folder:', err);
      setOpenFailed(true);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className={heading}>{t('help.sections.rejectedFolder.whatTitle')}</h3>
        <p className={body}>{t('help.sections.rejectedFolder.what')}</p>
      </div>

      <div>
        <h3 className={heading}>{t('help.sections.rejectedFolder.whenTitle')}</h3>
        <ul className={`list-disc pl-5 space-y-1 mb-2 ${body}`}>
          <li>{t('help.sections.rejectedFolder.when1')}</li>
          <li>{t('help.sections.rejectedFolder.when2')}</li>
          <li>{t('help.sections.rejectedFolder.when3')}</li>
        </ul>
        <p className={body}>{t('help.sections.rejectedFolder.whenClosing')}</p>
      </div>

      <div>
        <h3 className={heading}>{t('help.sections.rejectedFolder.securityTitle')}</h3>
        <ul className={`list-disc pl-5 space-y-1 ${body}`}>
          <li>{t('help.sections.rejectedFolder.security1')}</li>
          <li>{t('help.sections.rejectedFolder.security2')}</li>
          <li>{t('help.sections.rejectedFolder.security3')}</li>
          <li>{t('help.sections.rejectedFolder.security4')}</li>
        </ul>
      </div>

      <div className="p-4 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg">
        <p className="text-sm text-yellow-800 dark:text-yellow-200 font-medium mb-2">{t('help.sections.rejectedFolder.passphraseTitle')}</p>
        <p className="text-sm text-yellow-700 dark:text-yellow-300">{t('help.sections.rejectedFolder.passphrase')}</p>
      </div>

      <div>
        <h3 className={heading}>{t('help.sections.rejectedFolder.cleanupTitle')}</h3>
        <ol className={`list-decimal pl-5 space-y-1 mb-3 ${body}`}>
          <li>{t('help.sections.rejectedFolder.cleanup1')}</li>
          <li>{t('help.sections.rejectedFolder.cleanup2')}</li>
          <li>{t('help.sections.rejectedFolder.cleanup3')}</li>
          <li>{t('help.sections.rejectedFolder.cleanup4')}</li>
          <li>{t('help.sections.rejectedFolder.cleanup5')}</li>
        </ol>
        <Button variant="secondary" onClick={handleOpen}>
          {t('help.sections.rejectedFolder.openButton')}
        </Button>
        {openFailed && (
          <p className="mt-2 text-sm text-red-700 dark:text-red-300">{t('help.sections.rejectedFolder.openError')}</p>
        )}
        <p className={`mt-3 ${body}`}>{t('help.sections.rejectedFolder.cleanupWarning')}</p>
      </div>

      <div>
        <h3 className={heading}>{t('help.sections.rejectedFolder.restoreTitle')}</h3>
        <ol className={`list-decimal pl-5 space-y-1 ${body}`}>
          <li>{t('help.sections.rejectedFolder.restore1')}</li>
          <li>{t('help.sections.rejectedFolder.restore2')}</li>
          <li>{t('help.sections.rejectedFolder.restore3')}</li>
          <li>{t('help.sections.rejectedFolder.restore4')}</li>
        </ol>
      </div>
    </div>
  );
}
