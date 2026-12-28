import { Edit2, Trash2 } from 'lucide-react';
import { Button } from '~/components/Button';
import { Card } from '~/components/Card';
import { DetailRow } from '~/components/DetailRow';
import { Input } from '~/components/Input';
import { Modal } from '~/components/Modal';
import { Select } from '~/components/Select';
import { SensitivityBadge, SensitivitySelect } from '~/components/SensitivityControl';
import { TextArea } from '~/components/TextArea';
import { useModalForm } from '~/hooks/useModalForm';
import { confirmAction } from '~/lib/confirm-action';
import { useLanguage } from '~/lib/language-context';
import type { SensitivityLevel, ServiceStatus } from '~/types';

const STATUS_COLORS: Record<ServiceStatus, string> = {
  keep: 'bg-green-100 dark:bg-green-900 text-green-700 dark:text-green-300',
  cancel: 'bg-red-100 dark:bg-red-900 text-red-700 dark:text-red-300',
  transfer: 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300',
  review: 'bg-yellow-100 dark:bg-yellow-900 text-yellow-700 dark:text-yellow-300',
};

const STATUS_LABEL_KEYS: Record<ServiceStatus, string> = {
  keep: 'accounts.fields.statusKeep',
  cancel: 'accounts.fields.statusCancel',
  transfer: 'accounts.fields.statusTransfer',
  review: 'accounts.fields.statusReview',
};

export function StatusBadge({ status }: { status: ServiceStatus }) {
  const { t } = useLanguage();
  return <span className={`px-2 py-1 text-xs rounded ${STATUS_COLORS[status]}`}>{t(STATUS_LABEL_KEYS[status])}</span>;
}

interface ServiceAccount {
  id: string;
  status: ServiceStatus;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface ServiceField<T> {
  key: Exclude<keyof T & string, keyof ServiceAccount>;
  label: string;
  placeholder?: string;
  kind?: 'text' | 'date' | 'multiline' | 'checkbox';
}

interface ServiceAccountsCardProps<T extends ServiceAccount> {
  title: string;
  description: string;
  emptyText: string;
  addTitle: string;
  editTitle: string;
  addedMessage: string;
  updatedMessage: string;
  items: T[];
  // The first field names the entry and is required; the second is shown under it. The form
  // and the entry's details both come from this list, so no field can be entered but not shown.
  fields: [ServiceField<T>, ServiceField<T>, ...ServiceField<T>[]];
  onSave: (items: T[], message: string) => Promise<void>;
}

export function ServiceAccountsCard<T extends ServiceAccount>({
  title, description, emptyText, addTitle, editTitle, addedMessage, updatedMessage, items, fields, onSave,
}: ServiceAccountsCardProps<T>) {
  const { t } = useLanguage();
  const blank = {
    ...Object.fromEntries(fields.map(field => [field.key, field.kind === 'checkbox' ? false : ''])),
    status: 'review',
    notes: '',
    sensitivity: 'normal',
  };
  const form = useModalForm<Record<string, any>>(blank);
  const [nameField, typeField, ...detailFields] = fields;
  const canSave = Boolean(form.formData[nameField.key]?.trim());

  const handleSave = async () => {
    if (!canSave) return;
    const editingId = form.editingItem?.id;
    const updated = editingId
      ? items.map(item => (item.id === editingId ? { ...form.formData, id: item.id } as T : item))
      : [...items, { ...form.formData, id: crypto.randomUUID() } as unknown as T];
    await onSave(updated, editingId ? updatedMessage : addedMessage);
    form.closeModal();
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmAction(t('accounts.deleteItem')))) return;
    await onSave(items.filter(item => item.id !== id), t('accounts.itemDeleted'));
  };

  const displayValue = (item: T, field: ServiceField<T>) =>
    field.kind === 'checkbox' ? (item[field.key] ? t('common.yes') : undefined) : (item[field.key] as string | undefined);

  const statusOptions = (['keep', 'transfer', 'cancel', 'review'] as const)
    .map(status => ({ value: status, label: t(STATUS_LABEL_KEYS[status]) }));

  return (
    <Card title={title} action={<Button aria-label={addTitle} onClick={() => form.openModal()}>{t('common.add')}</Button>}>
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">{description}</p>
      <div className="space-y-3">
        {items.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400 text-sm italic">{emptyText}</p>
        ) : (
          items.map(item => {
            const name = String(item[nameField.key] ?? '');
            return (
              <div key={item.id} data-entry-id={item.id} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
                <div className="flex-1 min-w-0 break-words">
                  <div className="font-medium text-gray-900 dark:text-gray-100 flex items-center gap-2 flex-wrap">
                    {name}
                    <SensitivityBadge sensitivity={item.sensitivity} />
                  </div>
                  <div className="text-sm text-gray-600 dark:text-gray-400">{displayValue(item, typeField)}</div>
                  {detailFields.map(field => (
                    <DetailRow key={field.key} label={field.label} value={displayValue(item, field)} />
                  ))}
                  <DetailRow label={t('contacts.notes')} value={item.notes} />
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge status={item.status} />
                  <button aria-label={`${t('common.edit')} ${name}`} onClick={() => form.openModal(item)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                    <Edit2 className="w-5 h-5" />
                  </button>
                  <button aria-label={`${t('common.delete')} ${name}`} onClick={() => handleDelete(item.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                    <Trash2 className="w-5 h-5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <Modal isOpen={form.isModalOpen} onClose={form.closeModal} title={form.editingItem ? editTitle : addTitle} footer={<><Button variant="secondary" onClick={form.closeModal}>{t('common.cancel')}</Button><Button onClick={handleSave} disabled={!canSave}>{t('common.save')}</Button></>}>
        <div className="space-y-4">
          {[nameField, typeField].map((field, index) => (
            <Input key={field.key} label={field.label} aria-label={field.label} value={form.formData[field.key] || ''} onChange={(e) => form.updateField(field.key, e.target.value)} placeholder={field.placeholder} required={index === 0} />
          ))}
          <Select label={t('accounts.fields.status')} aria-label={t('accounts.fields.status')} value={form.formData.status || 'review'} onChange={(e) => form.updateField('status', e.target.value)} options={statusOptions} />
          {detailFields.map(field => {
            if (field.kind === 'checkbox') {
              return (
                <label key={field.key} className="flex items-center gap-2">
                  <input type="checkbox" checked={form.formData[field.key] || false} onChange={(e) => form.updateField(field.key, e.target.checked)} className="rounded border-gray-300 dark:border-gray-600" />
                  <span className="text-sm text-gray-700 dark:text-gray-300">{field.label}</span>
                </label>
              );
            }
            if (field.kind === 'multiline') {
              return <TextArea key={field.key} label={field.label} aria-label={field.label} value={form.formData[field.key] || ''} onChange={(e) => form.updateField(field.key, e.target.value)} placeholder={field.placeholder} rows={3} />;
            }
            return <Input key={field.key} label={field.label} aria-label={field.label} type={field.kind === 'date' ? 'date' : 'text'} value={form.formData[field.key] || ''} onChange={(e) => form.updateField(field.key, e.target.value)} placeholder={field.placeholder} />;
          })}
          <TextArea label={t('contacts.notes')} aria-label={t('contacts.notes')} value={form.formData.notes || ''} onChange={(e) => form.updateField('notes', e.target.value)} />
          <SensitivitySelect value={form.formData.sensitivity || 'normal'} onChange={(value) => form.updateField('sensitivity', value)} />
        </div>
      </Modal>
    </Card>
  );
}
