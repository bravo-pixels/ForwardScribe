import { useEffect, useState } from 'react';
import { AppLayout } from '~/components/AppLayout';
import { Card } from '~/components/Card';
import { Button } from '~/components/Button';
import { Modal } from '~/components/Modal';
import { Input } from '~/components/Input';
import { TextArea } from '~/components/TextArea';
import { WarningBanner } from '~/components/WarningBanner';
import { useSession } from '~/lib/session-context';
import { useModalForm } from '~/hooks/useModalForm';
import { usePlanUpdater } from '~/hooks/usePlanUpdater';
import { useLanguage } from '~/lib/language-context';
import { confirmAction } from '~/lib/confirm-action';
import { DetailRow } from '~/components/DetailRow';
import { SensitivitySelect, SensitivityBadge, IncludeInExportCheckbox } from '~/components/SensitivityControl';
import type { SecurityQuestion, SensitivityLevel } from '~/types';
import { Edit2, Trash2 } from 'lucide-react';

export default function SecurityRecovery() {
  const { plan } = useSession();
  const { updatePlan } = usePlanUpdater();
  const { t } = useLanguage();

  // Local drafts for the free-typed fields below, so saving (and the "saved"
  // toast) only fires when the user explicitly clicks Save, not on every
  // keystroke. Each field's sensitivity travels with its draft, so toggling
  // "include in export" is part of the same explicit Save.
  const [backupCodesDraft, setBackupCodesDraft] = useState(plan?.securityRecovery.backupCodes ?? '');
  const [backupCodesSensitivityDraft, setBackupCodesSensitivityDraft] = useState<SensitivityLevel>(plan?.securityRecovery.backupCodesSensitivity ?? 'normal');
  const [recoveryNotesDraft, setRecoveryNotesDraft] = useState(plan?.securityRecovery.recoveryNotes ?? '');
  const [recoveryNotesSensitivityDraft, setRecoveryNotesSensitivityDraft] = useState<SensitivityLevel>(plan?.securityRecovery.recoveryNotesSensitivity ?? 'normal');

  useEffect(() => {
    setBackupCodesDraft(plan?.securityRecovery.backupCodes ?? '');
    setBackupCodesSensitivityDraft(plan?.securityRecovery.backupCodesSensitivity ?? 'normal');
  }, [plan?.securityRecovery.backupCodes, plan?.securityRecovery.backupCodesSensitivity]);

  useEffect(() => {
    setRecoveryNotesDraft(plan?.securityRecovery.recoveryNotes ?? '');
    setRecoveryNotesSensitivityDraft(plan?.securityRecovery.recoveryNotesSensitivity ?? 'normal');
  }, [plan?.securityRecovery.recoveryNotes, plan?.securityRecovery.recoveryNotesSensitivity]);

  const questionForm = useModalForm<Partial<SecurityQuestion>>({ question: '', answer: '', notes: '', sensitivity: 'normal' });

  const handleSaveQuestion = async () => {
    if (!plan || !questionForm.formData.question) return;
    const updated = questionForm.editingItem
      ? plan.securityRecovery.securityQuestions.map(q => q.id === questionForm.editingItem!.id ? { ...questionForm.formData, id: q.id } as SecurityQuestion : q)
      : [...plan.securityRecovery.securityQuestions, { ...questionForm.formData, id: crypto.randomUUID() } as SecurityQuestion];
    await updatePlan({ ...plan, securityRecovery: { ...plan.securityRecovery, securityQuestions: updated } }, t('securityRecovery.questionSaved'));
    questionForm.closeModal();
  };

  const handleDeleteQuestion = async (id: string) => {
    if (!plan || !(await confirmAction(t('securityRecovery.deleteConfirm')))) return;
    const updated = plan.securityRecovery.securityQuestions.filter(q => q.id !== id);
    await updatePlan({ ...plan, securityRecovery: { ...plan.securityRecovery, securityQuestions: updated } }, t('securityRecovery.questionDeleted'));
  };

  const handleUpdateNotes = async (
    field: 'backupCodes' | 'recoveryNotes',
    value: string,
    sensitivityField: 'backupCodesSensitivity' | 'recoveryNotesSensitivity',
    sensitivity: SensitivityLevel
  ) => {
    if (!plan) return;
    await updatePlan({ ...plan, securityRecovery: { ...plan.securityRecovery, [field]: value, [sensitivityField]: sensitivity } }, t('securityRecovery.notesUpdated'));
  };

  return (
    <AppLayout>
      {plan && (
      <div className="space-y-4 sm:space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{t('securityRecovery.title')}</h1>
          <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400">
            {t('securityRecovery.description')}
          </p>
        </div>

        <WarningBanner type="warning">
          <strong>{t('securityRecovery.highSensitivity')}</strong> {t('securityRecovery.highSensitivityText')}
        </WarningBanner>

        <Card title={t('securityRecovery.securityQuestions')} action={<Button onClick={() => questionForm.openModal()}>{t('securityRecovery.addQuestion')}</Button>}>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            {t('securityRecovery.securityQuestionsDescription')}
          </p>
          <div className="space-y-3">
            {plan.securityRecovery.securityQuestions.length === 0 ? (
              <p className="text-gray-500 dark:text-gray-400 text-sm italic">{t('securityRecovery.noQuestionsYet')}</p>
            ) : (
              plan.securityRecovery.securityQuestions.map(question => (
                <div key={question.id} data-entry-id={question.id} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <div>
                    <div className="font-medium text-gray-900 dark:text-gray-100 flex items-center gap-2 flex-wrap">
                      {question.question}
                      <SensitivityBadge sensitivity={question.sensitivity} />
                    </div>
                    <div className="text-sm text-gray-600 dark:text-gray-400 mt-3"><span className="font-bold text-gray-700 dark:text-gray-300">{t('securityRecovery.answerLabel')}</span> {question.answer}</div>
                    <DetailRow label={t('contacts.notes')} value={question.notes} />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => questionForm.openModal(question)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                      <Edit2 className="w-5 h-5" />
                    </button>
                    <button onClick={() => handleDeleteQuestion(question.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card title={t('securityRecovery.backupCodes')}>
          <TextArea
            label={t('securityRecovery.backupCodesLabel')}
            data-entry-id="securityRecovery.backupCodes"
            value={backupCodesDraft}
            onChange={(e) => setBackupCodesDraft(e.target.value)}
            placeholder={t('securityRecovery.backupCodesPlaceholder')}
            rows={4}
            helpText={t('securityRecovery.backupCodesHelpText')}
          />
          <div className="mt-2">
            <IncludeInExportCheckbox
              id="backupCodesSensitivity"
              sensitivity={backupCodesSensitivityDraft}
              onChange={setBackupCodesSensitivityDraft}
            />
          </div>
          <div className="mt-2 flex justify-end">
            <Button
              onClick={() => handleUpdateNotes('backupCodes', backupCodesDraft, 'backupCodesSensitivity', backupCodesSensitivityDraft)}
              disabled={backupCodesDraft === (plan.securityRecovery.backupCodes ?? '') && backupCodesSensitivityDraft === plan.securityRecovery.backupCodesSensitivity}
            >
              {t('common.save')}
            </Button>
          </div>
        </Card>

        <Card title={t('securityRecovery.recoveryNotes')}>
          <TextArea
            label={t('securityRecovery.recoveryNotesLabel')}
            data-entry-id="securityRecovery.recoveryNotes"
            value={recoveryNotesDraft}
            onChange={(e) => setRecoveryNotesDraft(e.target.value)}
            placeholder={t('securityRecovery.recoveryNotesPlaceholder')}
            rows={4}
            helpText={t('securityRecovery.recoveryNotesHelpText')}
          />
          <div className="mt-2">
            <IncludeInExportCheckbox
              id="recoveryNotesSensitivity"
              sensitivity={recoveryNotesSensitivityDraft}
              onChange={setRecoveryNotesSensitivityDraft}
            />
          </div>
          <div className="mt-2 flex justify-end">
            <Button
              onClick={() => handleUpdateNotes('recoveryNotes', recoveryNotesDraft, 'recoveryNotesSensitivity', recoveryNotesSensitivityDraft)}
              disabled={recoveryNotesDraft === (plan.securityRecovery.recoveryNotes ?? '') && recoveryNotesSensitivityDraft === plan.securityRecovery.recoveryNotesSensitivity}
            >
              {t('common.save')}
            </Button>
          </div>
        </Card>

        <Modal
          isOpen={questionForm.isModalOpen}
          onClose={questionForm.closeModal}
          title={questionForm.editingItem ? t('securityRecovery.editQuestion') : t('securityRecovery.addQuestion')}
          footer={
            <>
              <Button variant="secondary" onClick={questionForm.closeModal}>{t('common.cancel')}</Button>
              <Button onClick={handleSaveQuestion} disabled={!questionForm.formData.question?.trim()}>{t('common.save')}</Button>
            </>
          }
        >
          <div className="space-y-4">
            <Input
              label={t('securityRecovery.fields.securityQuestion')}
              value={questionForm.formData.question || ''}
              onChange={(e) => questionForm.updateField('question', e.target.value)}
              placeholder={t('securityRecovery.fields.questionPlaceholder')}
              required
            />
            <Input
              label={t('securityRecovery.fields.answer')}
              value={questionForm.formData.answer || ''}
              onChange={(e) => questionForm.updateField('answer', e.target.value)}
              placeholder={t('securityRecovery.fields.answerPlaceholder')}
            />
            <TextArea
              label={t('contacts.notes')}
              value={questionForm.formData.notes || ''}
              onChange={(e) => questionForm.updateField('notes', e.target.value)}
              placeholder={t('securityRecovery.fields.notesPlaceholder')}
              rows={2}
            />
            <SensitivitySelect
              value={questionForm.formData.sensitivity || 'normal'}
              onChange={(value) => questionForm.updateField('sensitivity', value)}
            />
          </div>
        </Modal>
      </div>
      )}
    </AppLayout>
  );
}
