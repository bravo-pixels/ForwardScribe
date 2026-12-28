import { AppLayout } from '~/components/AppLayout';
import { Button } from '~/components/Button';
import { Modal } from '~/components/Modal';
import { Input } from '~/components/Input';
import { TextArea } from '~/components/TextArea';
import { EmptyState } from '~/components/EmptyState';
import { SensitivitySelect, SensitivityBadge } from '~/components/SensitivityControl';
import { useSession } from '~/lib/session-context';
import { useModalForm } from '~/hooks/useModalForm';
import { usePlanUpdater } from '~/hooks/usePlanUpdater';
import { useLanguage } from '~/lib/language-context';
import { confirmAction } from '~/lib/confirm-action';
import type { HomeItem } from '~/types';
import { Edit2, Trash2 } from 'lucide-react';

export function meta() {
  return [
    { title: "Home - ForwardScribe" },
    { name: "description", content: "Details about care and maintenance of the living space" },
  ];
}

export default function Home() {
  const { plan } = useSession();
  const { updatePlan } = usePlanUpdater();
  const { t } = useLanguage();

  const itemForm = useModalForm<Partial<HomeItem>>({
    title: '',
    notes: '',
    sensitivity: 'normal',
  });

  const handleSaveItem = async () => {
    if (!plan || !itemForm.formData.title?.trim()) return;

    const now = new Date().toISOString();
    const item: HomeItem = {
      id: itemForm.editingItem?.id || crypto.randomUUID(),
      title: itemForm.formData.title || '',
      notes: itemForm.formData.notes || '',
      dateCreated: itemForm.editingItem?.dateCreated || now,
      dateModified: now,
      sensitivity: itemForm.formData.sensitivity || 'normal',
    };

    const updated = itemForm.editingItem
      ? plan.home.map((i) => (i.id === itemForm.editingItem!.id ? item : i))
      : [...plan.home, item];

    await updatePlan({ ...plan, home: updated }, itemForm.editingItem ? t('home.itemUpdated') : t('home.itemAdded'));
    itemForm.closeModal();
  };

  const handleDeleteItem = async (id: string) => {
    if (!plan) return;
    if (!(await confirmAction(t('home.deleteConfirm')))) return;
    const updated = plan.home.filter((i) => i.id !== id);
    await updatePlan({ ...plan, home: updated }, t('home.itemDeleted'));
  };

  const sortedItems = plan?.home
    ? [...plan.home].sort((a, b) => new Date(b.dateModified).getTime() - new Date(a.dateModified).getTime())
    : [];

  return (
    <AppLayout>
      {plan && (
        <div className="space-y-4 sm:space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-1 sm:mb-2">{t('home.title')}</h1>
              <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400">{t('home.description')}</p>
            </div>
            <Button onClick={() => itemForm.openModal()} className="sm:flex-shrink-0">{t('home.addItem')}</Button>
          </div>

          {sortedItems.length === 0 ? (
            <EmptyState
              title={t('home.noItemsYet')}
              description={t('home.noItemsDescription')}
              actionLabel={t('home.addItem')}
              onAction={() => itemForm.openModal()}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {sortedItems.map((item) => (
                <div
                  key={item.id}
                  data-entry-id={item.id}
                  className="rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm hover:shadow-md transition-shadow overflow-hidden flex flex-col bg-white dark:bg-gray-800"
                >
                  <div className="p-4 flex-1 flex flex-col">
                    <div className="flex items-center gap-2 flex-wrap mb-2">
                      <h3 className="font-semibold text-gray-900 dark:text-gray-100 text-lg truncate">{item.title}</h3>
                      <SensitivityBadge sensitivity={item.sensitivity} />
                    </div>

                    <div className="flex-1 min-h-0">
                      {item.notes && (
                        <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap line-clamp-6">{item.notes}</p>
                      )}
                    </div>

                    <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end text-xs text-gray-500 dark:text-gray-400">
                      <div className="flex gap-1">
                        <button
                          onClick={() => itemForm.openModal(item)}
                          className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded transition-colors"
                          title={t('home.editItemTitle')}
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteItem(item.id)}
                          className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded transition-colors"
                          title={t('home.deleteItemTitle')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Modal
            isOpen={itemForm.isModalOpen}
            onClose={itemForm.closeModal}
            title={itemForm.editingItem ? t('home.editItem') : t('home.addItem')}
            footer={
              <>
                <Button variant="secondary" onClick={itemForm.closeModal}>
                  {t('common.cancel')}
                </Button>
                <Button onClick={handleSaveItem} disabled={!itemForm.formData.title?.trim()}>
                  {t('common.save')}
                </Button>
              </>
            }
          >
            <div className="space-y-4">
              <Input
                label={t('home.itemTitle')}
                value={itemForm.formData.title || ''}
                onChange={(e) => itemForm.updateField('title', e.target.value)}
                placeholder={t('home.itemTitlePlaceholder')}
                required
              />

              <TextArea
                label={t('home.itemNotes')}
                value={itemForm.formData.notes || ''}
                onChange={(e) => itemForm.updateField('notes', e.target.value)}
                placeholder={t('home.itemNotesPlaceholder')}
                rows={8}
              />

              <SensitivitySelect
                value={itemForm.formData.sensitivity || 'normal'}
                onChange={(value) => itemForm.updateField('sensitivity', value)}
              />
            </div>
          </Modal>
        </div>
      )}
    </AppLayout>
  );
}
