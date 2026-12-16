import { Modal } from './Modal';
import { Button } from './Button';
import { useSession } from '~/lib/session-context';
import { useLanguage } from '~/lib/language-context';

export function StaleWriteModal() {
  const { staleWriteBlocked, cancelStaleWrite, reloadVaultAfterStaleWrite } = useSession();
  const { t } = useLanguage();

  return (
    <Modal
      isOpen={staleWriteBlocked}
      onClose={cancelStaleWrite}
      title={t('staleWrite.title')}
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
      <p className="text-sm text-gray-700 dark:text-gray-300">{t('staleWrite.description')}</p>
    </Modal>
  );
}
