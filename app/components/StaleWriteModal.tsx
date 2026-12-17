import { Modal } from './Modal';
import { Button } from './Button';
import { useSession } from '~/lib/session-context';
import { useLanguage } from '~/lib/language-context';

export function StaleWriteModal() {
  const { staleWrite, cancelStaleWrite, reloadVaultAfterStaleWrite } = useSession();
  const { t } = useLanguage();
  const isMissing = staleWrite === 'missing';

  return (
    <Modal
      isOpen={staleWrite !== null}
      onClose={cancelStaleWrite}
      title={isMissing ? t('staleWrite.missingTitle') : t('staleWrite.title')}
      footer={
        <>
          <Button variant="secondary" onClick={cancelStaleWrite}>
            {t('staleWrite.cancel')}
          </Button>
          <Button variant="danger" onClick={reloadVaultAfterStaleWrite}>
            {t('staleWrite.reloadButton')}
          </Button>
        </>
      }
    >
      <p className="text-sm text-gray-700 dark:text-gray-300">
        {isMissing ? t('staleWrite.missingDescription') : t('staleWrite.description')}
      </p>
    </Modal>
  );
}
