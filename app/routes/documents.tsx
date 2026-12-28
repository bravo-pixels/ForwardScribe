import { useState } from 'react';
import { AppLayout } from '~/components/AppLayout';
import { Card } from '~/components/Card';
import { Button } from '~/components/Button';
import { Modal } from '~/components/Modal';
import { Input } from '~/components/Input';
import { TextArea } from '~/components/TextArea';
import { Select } from '~/components/Select';
import { WarningBanner } from '~/components/WarningBanner';
import { useSession } from '~/lib/session-context';
import { useLanguage } from '~/lib/language-context';
import { confirmAction } from '~/lib/confirm-action';
import { useToast } from '~/lib/toast-context';
import { useModalForm } from '~/hooks/useModalForm';
import { usePlanUpdater } from '~/hooks/usePlanUpdater';
import { DetailRow } from '~/components/DetailRow';
import type { Document, DocumentAttachment, LocationType, SensitivityLevel } from '~/types';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_TOTAL_ATTACHMENT_BYTES,
  formatBytes,
  totalAttachmentBytes,
  readFileAsAttachment,
  attachmentDataUrl,
  isPreviewableAttachment,
  downloadAttachment,
} from '~/lib/attachments';
import { Edit2, Trash2, Paperclip } from 'lucide-react';

export default function Documents() {
  const { plan } = useSession();
  const { t } = useLanguage();
  const { updatePlan } = usePlanUpdater();
  const { showToast } = useToast();
  const [attachmentError, setAttachmentError] = useState('');

  const handleDownload = (attachment: DocumentAttachment) => {
    downloadAttachment(attachment).catch(() => {
      showToast(t('documents.fields.attachmentDownloadError'), 'error');
    });
  };

  const documentForm = useModalForm<Partial<Document>>({
    title: '',
    locationType: 'physical',
    location: '',
    details: '',
    notes: '',
    sensitivity: 'normal',
  });

  const openDocumentModal = (doc?: Document) => {
    setAttachmentError('');
    documentForm.openModal(doc);
  };

  const closeDocumentModal = () => {
    setAttachmentError('');
    documentForm.closeModal();
  };

  const handleAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !plan) return;

    setAttachmentError('');

    if (file.size > MAX_ATTACHMENT_BYTES) {
      setAttachmentError(t('documents.fields.attachmentTooLarge', { max: formatBytes(MAX_ATTACHMENT_BYTES) }));
      return;
    }

    // Vault total, minus this document's on-disk contribution (it's being replaced),
    // plus whatever's already staged in this modal session (not yet saved).
    const onDiskDocTotal = plan.documents
      .find(d => d.id === documentForm.editingItem?.id)
      ?.attachments?.reduce((sum, a) => sum + a.size, 0) ?? 0;
    const stagedTotal = documentForm.formData.attachments?.reduce((sum, a) => sum + a.size, 0) ?? 0;
    const projectedTotal = totalAttachmentBytes(plan.documents) - onDiskDocTotal + stagedTotal + file.size;
    if (projectedTotal > MAX_TOTAL_ATTACHMENT_BYTES) {
      setAttachmentError(t('documents.fields.attachmentTotalTooLarge', { max: formatBytes(MAX_TOTAL_ATTACHMENT_BYTES) }));
      return;
    }

    try {
      const attachment = await readFileAsAttachment(file);
      documentForm.updateField('attachments', [...(documentForm.formData.attachments ?? []), attachment]);
    } catch {
      setAttachmentError(t('documents.fields.attachmentReadError'));
    }
  };

  const handleRemoveAttachment = (index: number) => {
    documentForm.updateField('attachments', (documentForm.formData.attachments ?? []).filter((_, i) => i !== index));
    setAttachmentError('');
  };

  const handleSave = async () => {
    if (!plan || !documentForm.formData.title) return;

    const updatedDocs = documentForm.editingItem
      ? plan.documents.map(d => d.id === documentForm.editingItem!.id ? { ...documentForm.formData, id: d.id } as Document : d)
      : [...plan.documents, { ...documentForm.formData, id: crypto.randomUUID() } as Document];

    const updatedPlan = { ...plan, documents: updatedDocs };
    await updatePlan(updatedPlan, documentForm.editingItem ? t('documents.documentUpdated') : t('documents.documentAdded'));
    closeDocumentModal();
  };

  const handleDelete = async (id: string) => {
    if (!plan || !(await confirmAction(t('documents.deleteDocument')))) return;

    const updatedDocs = plan.documents.filter(d => d.id !== id);
    const updatedPlan = { ...plan, documents: updatedDocs };
    await updatePlan(updatedPlan, t('documents.documentDeleted'));
  };

  const locationOptions = [
    { value: 'physical', label: t('documents.fields.locationTypePhysical') },
    { value: 'digital', label: t('documents.fields.locationTypeDigital') },
    { value: 'both', label: t('documents.fields.locationTypeBoth') },
  ];

  const sensitivityOptions = [
    { value: 'normal', label: t('documents.fields.sensitivityNormal') },
    { value: 'high', label: t('documents.fields.sensitivityHigh') },
  ];

  return (
    <AppLayout>
      {plan && (() => {
        const normalDocs = plan.documents.filter(d => d.sensitivity === 'normal');
        const highSensitivityDocs = plan.documents.filter(d => d.sensitivity === 'high');

        return (
      <div className="space-y-4 sm:space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{t('documents.title')}</h1>
          <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400">{t('documents.description')}</p>
        </div>

        <WarningBanner type="warning">
          <strong>{t('documents.securityReminder')}</strong> {t('documents.securityReminderText')}
        </WarningBanner>

        <Card title={t('documents.title')} action={<Button onClick={() => openDocumentModal()}>{t('documents.addDocument')}</Button>}>
          {plan.documents.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-gray-500 dark:text-gray-400 mb-4">{t('documents.noDocumentsYet')}</p>
              <Button onClick={() => openDocumentModal()}>{t('documents.addFirstDocument')}</Button>
            </div>
          ) : (
            <div className="space-y-6">
              {normalDocs.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">{t('documents.normalDocuments')}</h3>
                  <div className="space-y-3">
                    {normalDocs.map(doc => (
                      <div key={doc.id} data-entry-id={doc.id} className="flex items-start justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
                        <div className="flex-1">
                          <div className="font-medium text-gray-900 dark:text-gray-100">{doc.title}</div>
                          <div className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                            <span className="inline-flex items-center gap-1">
                              {doc.locationType === 'physical' && '📄'}
                              {doc.locationType === 'digital' && '💾'}
                              {doc.locationType === 'both' && '📄💾'}
                              <span className="capitalize">{doc.locationType}</span>
                            </span>
                          </div>
                          <div className="text-sm text-gray-700 dark:text-gray-300 mt-1">{doc.location}</div>
                          <DetailRow label={t('documents.fields.details')} value={doc.details} />
                          <DetailRow label={t('documents.fields.notes')} value={doc.notes} />
                          {doc.attachments && doc.attachments.length > 0 && (
                            <div className="mt-1 flex flex-col items-start gap-1">
                              {doc.attachments.map((attachment, i) => (
                                <button
                                  key={i}
                                  onClick={() => handleDownload(attachment)}
                                  className="inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  <Paperclip className="w-3.5 h-3.5" />
                                  {attachment.filename} ({formatBytes(attachment.size)})
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2 ml-4">
                          <button onClick={() => openDocumentModal(doc)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                            <Edit2 className="w-5 h-5" />
                          </button>
                          <button onClick={() => handleDelete(doc.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                            <Trash2 className="w-5 h-5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {highSensitivityDocs.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">{t('documents.highSensitivityDocuments')}</h3>
                  <div className="bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3 mb-3 text-sm text-yellow-800 dark:text-yellow-200">
                    <strong>{t('documents.highSensitivityNote')}</strong> {t('documents.highSensitivityNoteText')}
                  </div>
                  <div className="space-y-3">
                    {highSensitivityDocs.map(doc => (
                      <div key={doc.id} data-entry-id={doc.id} className="flex items-start justify-between p-4 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg">
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <div className="font-medium text-gray-900 dark:text-gray-100">{doc.title}</div>
                            <span className="text-xs bg-red-600 text-white px-2 py-1 rounded">{t('documents.highSensitivity')}</span>
                          </div>
                          <div className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                            <span className="inline-flex items-center gap-1">
                              {doc.locationType === 'physical' && '📄'}
                              {doc.locationType === 'digital' && '💾'}
                              {doc.locationType === 'both' && '📄💾'}
                              <span className="capitalize">{doc.locationType}</span>
                            </span>
                          </div>
                          <div className="text-sm text-gray-700 dark:text-gray-300 mt-1">{doc.location}</div>
                          <DetailRow label={t('documents.fields.details')} value={doc.details} />
                          <DetailRow label={t('documents.fields.notes')} value={doc.notes} />
                          {doc.attachments && doc.attachments.length > 0 && (
                            <div className="mt-1 flex flex-col items-start gap-1">
                              {doc.attachments.map((attachment, i) => (
                                <button
                                  key={i}
                                  onClick={() => handleDownload(attachment)}
                                  className="inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  <Paperclip className="w-3.5 h-3.5" />
                                  {attachment.filename} ({formatBytes(attachment.size)})
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2 ml-4">
                          <button onClick={() => openDocumentModal(doc)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                            <Edit2 className="w-5 h-5" />
                          </button>
                          <button onClick={() => handleDelete(doc.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                            <Trash2 className="w-5 h-5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>

        <Modal
          isOpen={documentForm.isModalOpen}
          onClose={closeDocumentModal}
          title={documentForm.editingItem ? t('documents.editDocument') : t('documents.addDocument')}
          footer={
            <>
              <Button variant="secondary" onClick={closeDocumentModal}>{t('common.cancel')}</Button>
              <Button onClick={handleSave} disabled={!documentForm.formData.title?.trim()}>{t('common.save')}</Button>
            </>
          }
        >
          <div className="space-y-4">
            <Input
              label={t('documents.fields.documentTitle')}
              value={documentForm.formData.title || ''}
              onChange={(e) => documentForm.updateField('title', e.target.value)}
              placeholder={t('documents.fields.documentTitlePlaceholder')}
              required
            />

            <Select
              label={t('documents.fields.locationType')}
              value={documentForm.formData.locationType || 'physical'}
              onChange={(e) => documentForm.updateField('locationType', e.target.value as LocationType)}
              options={locationOptions}
            />

            <Input
              label={t('documents.fields.location')}
              value={documentForm.formData.location || ''}
              onChange={(e) => documentForm.updateField('location', e.target.value)}
              placeholder={t('documents.fields.locationPlaceholder')}
            />

            <TextArea
              label={t('documents.fields.details')}
              value={documentForm.formData.details || ''}
              onChange={(e) => documentForm.updateField('details', e.target.value)}
              placeholder={t('documents.fields.detailsPlaceholder')}
            />

            <TextArea
              label={t('documents.fields.notes')}
              value={documentForm.formData.notes || ''}
              onChange={(e) => documentForm.updateField('notes', e.target.value)}
              placeholder={t('documents.fields.notesPlaceholder')}
            />

            <div>
              <Select
                label={t('documents.fields.sensitivityLevel')}
                value={documentForm.formData.sensitivity || 'normal'}
                onChange={(e) => documentForm.updateField('sensitivity', e.target.value as SensitivityLevel)}
                options={sensitivityOptions}
              />
              {documentForm.formData.sensitivity === 'high' && (
                <div className="mt-2 text-sm text-yellow-700 dark:text-yellow-300 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded p-2">
                  {t('documents.excludedFromExport')}
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                {t('documents.fields.attachments')}
              </label>
              {documentForm.formData.attachments && documentForm.formData.attachments.length > 0 && (
                <div className="space-y-2 mb-2">
                  {documentForm.formData.attachments.map((attachment, index) => (
                    <div key={index}>
                      <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-900 rounded-lg">
                        <div className="min-w-0 flex items-center gap-2">
                          <Paperclip className="w-4 h-4 flex-shrink-0 text-gray-500 dark:text-gray-400" />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{attachment.filename}</div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">{formatBytes(attachment.size)}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveAttachment(index)}
                          className="ml-3 p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded flex-shrink-0 cursor-pointer"
                          aria-label={t('documents.fields.removeAttachment')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {isPreviewableAttachment(attachment) && (
                        <div className="mt-1 border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
                          {attachment.mimeType === 'application/pdf' ? (
                            <embed src={attachmentDataUrl(attachment)} type="application/pdf" className="w-full h-64" />
                          ) : (
                            <img
                              src={attachmentDataUrl(attachment)}
                              alt={attachment.filename}
                              className="w-full max-h-64 object-contain bg-white"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <input
                type="file"
                onChange={handleAttachmentChange}
                className="block w-full text-sm text-gray-500 dark:text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-blue-50 dark:file:bg-blue-950 file:text-blue-700 dark:file:text-blue-300 hover:file:bg-blue-100 dark:hover:file:bg-blue-900"
              />
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {t('documents.fields.attachmentHelp', { max: formatBytes(MAX_ATTACHMENT_BYTES) })}
              </p>
              {attachmentError && (
                <p className="mt-1 text-sm text-red-600 dark:text-red-400">{attachmentError}</p>
              )}
            </div>
          </div>
        </Modal>
      </div>
        );
      })()}
    </AppLayout>
  );
}
