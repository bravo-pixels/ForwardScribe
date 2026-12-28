import { useState } from 'react';
import { AppLayout } from '~/components/AppLayout';
import { Card } from '~/components/Card';
import { Button } from '~/components/Button';
import { Modal } from '~/components/Modal';
import { Input } from '~/components/Input';
import { TextArea } from '~/components/TextArea';
import { EmptyState } from '~/components/EmptyState';
import { SensitivitySelect, SensitivityBadge } from '~/components/SensitivityControl';
import { useClearFilterForSearch } from '~/lib/search-context';
import { useSession } from '~/lib/session-context';
import { useModalForm } from '~/hooks/useModalForm';
import { usePlanUpdater } from '~/hooks/usePlanUpdater';
import { useLanguage } from '~/lib/language-context';
import { confirmAction } from '~/lib/confirm-action';
import type { Note } from '~/types';
import { Pin, Edit2, Trash2 } from 'lucide-react';

export default function Notes() {
  const { plan } = useSession();
  const { updatePlan } = usePlanUpdater();
  const { t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  useClearFilterForSearch(() => setSearchQuery(''));

  const noteForm = useModalForm<Partial<Note>>({
    title: '',
    content: '',
    category: '',
    isPinned: false,
    color: '#ffffff',
    sensitivity: 'normal',
  });

  const colorOptions = [
    { value: '#ffffff', label: t('notes.colors.white'), color: '#ffffff' },
    { value: '#fef3c7', label: t('notes.colors.yellow'), color: '#fef3c7' },
    { value: '#dbeafe', label: t('notes.colors.blue'), color: '#dbeafe' },
    { value: '#fce7f3', label: t('notes.colors.pink'), color: '#fce7f3' },
    { value: '#f3e8ff', label: t('notes.colors.purple'), color: '#f3e8ff' },
    { value: '#e0e7ff', label: t('notes.colors.indigo'), color: '#e0e7ff' },
    { value: '#d1fae5', label: t('notes.colors.green'), color: '#d1fae5' },
    { value: '#fed7aa', label: t('notes.colors.orange'), color: '#fed7aa' },
  ];

  const handleSaveNote = async () => {
    if (!plan || !noteForm.formData.title?.trim()) return;

    const now = new Date().toISOString();
    const note: Note = {
      id: noteForm.editingItem?.id || crypto.randomUUID(),
      title: noteForm.formData.title || '',
      content: noteForm.formData.content || '',
      category: noteForm.formData.category || '',
      dateCreated: noteForm.editingItem?.dateCreated || now,
      dateModified: now,
      isPinned: noteForm.formData.isPinned || false,
      color: noteForm.formData.color || '#ffffff',
      sensitivity: noteForm.formData.sensitivity || 'normal',
    };

    const updated = noteForm.editingItem
      ? plan.notes.map((n) => (n.id === noteForm.editingItem!.id ? note : n))
      : [...plan.notes, note];

    await updatePlan({ ...plan, notes: updated }, noteForm.editingItem ? t('notes.noteUpdated') : t('notes.noteAdded'));
    noteForm.closeModal();
  };

  const handleDeleteNote = async (id: string) => {
    if (!plan) return;
    if (!(await confirmAction(t('notes.deleteConfirm')))) return;
    const updated = plan.notes.filter((n) => n.id !== id);
    await updatePlan({ ...plan, notes: updated }, t('notes.noteDeleted'));
  };

  const handleTogglePin = async (note: Note) => {
    if (!plan) return;
    const updated = plan.notes.map((n) => (n.id === note.id ? { ...n, isPinned: !n.isPinned } : n));
    await updatePlan({ ...plan, notes: updated }, note.isPinned ? t('notes.noteUnpinned') : t('notes.notePinned'));
  };

  const filteredNotes = plan?.notes.filter((note) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    return (
      note.title.toLowerCase().includes(query) ||
      note.content.toLowerCase().includes(query) ||
      note.category.toLowerCase().includes(query)
    );
  }) || [];

  const pinnedNotes = filteredNotes.filter((n) => n.isPinned).sort((a, b) => new Date(b.dateModified).getTime() - new Date(a.dateModified).getTime());
  const unpinnedNotes = filteredNotes.filter((n) => !n.isPinned).sort((a, b) => new Date(b.dateModified).getTime() - new Date(a.dateModified).getTime());
  const sortedNotes = [...pinnedNotes, ...unpinnedNotes];

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInMs = now.getTime() - date.getTime();
    const diffInDays = Math.floor(diffInMs / (1000 * 60 * 60 * 24));

    if (diffInDays === 0) return t('notes.dateFormat.today');
    if (diffInDays === 1) return t('notes.dateFormat.yesterday');
    if (diffInDays < 7) return t('notes.dateFormat.daysAgo', { count: diffInDays });
    return date.toLocaleDateString();
  };

  return (
    <AppLayout>
      {plan && (
        <div className="space-y-4 sm:space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-1 sm:mb-2">{t('notes.title')}</h1>
              <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400">{t('notes.description')}</p>
            </div>
            <Button onClick={() => noteForm.openModal()} className="sm:flex-shrink-0">{t('notes.addNote')}</Button>
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
            <Input
              label=""
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('notes.searchPlaceholder')}
            />
          </div>

          {sortedNotes.length === 0 ? (
            <EmptyState
              title={searchQuery ? t('notes.noMatchingNotes') : t('notes.noNotesYet')}
              description={
                searchQuery
                  ? t('notes.tryDifferentSearch')
                  : t('notes.noNotesDescription')
              }
              actionLabel={t('notes.addNote')}
              onAction={() => noteForm.openModal()}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {sortedNotes.map((note) => (
                <div
                  key={note.id}
                  data-entry-id={note.id}
                  // Note cards match the app's standard card background (like every other card),
                  // so they stay dark-mode consistent. note.color becomes a left-border accent
                  // stripe instead of a full-card fill — a light pastel fill can't be dark-mode
                  // aware by definition, so it can't drive the background anymore.
                  className="rounded-lg border border-gray-200 dark:border-gray-700 border-l-4 bg-white dark:bg-gray-800 shadow-sm hover:shadow-md transition-shadow overflow-hidden flex flex-col"
                  style={{ borderLeftColor: note.color }}
                >
                  <div className="p-4 flex-1 flex flex-col">
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-gray-900 dark:text-gray-100 text-lg truncate">{note.title}</h3>
                          <SensitivityBadge sensitivity={note.sensitivity} />
                        </div>
                        {note.category && (
                          <span className="inline-block mt-1 text-xs bg-gray-700 text-white px-2 py-1 rounded">
                            {note.category}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => handleTogglePin(note)}
                        className={`ml-2 p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors ${note.isPinned ? 'text-yellow-600 dark:text-yellow-400' : 'text-gray-400 dark:text-gray-500'}`}
                        title={note.isPinned ? t('notes.unpinNote') : t('notes.pinNote')}
                      >
                        <Pin className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="flex-1 min-h-0">
                      {note.content && (
                        <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap line-clamp-6">{note.content}</p>
                      )}
                    </div>

                    <div className="mt-3 pt-3 border-t border-gray-300 dark:border-gray-600 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                      <span>{formatDate(note.dateModified)}</span>
                      <div className="flex gap-1">
                        <button
                          onClick={() => noteForm.openModal(note)}
                          className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded transition-colors"
                          title={t('notes.editNoteTitle')}
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteNote(note.id)}
                          className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded transition-colors"
                          title={t('notes.deleteNoteTitle')}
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
            isOpen={noteForm.isModalOpen}
            onClose={noteForm.closeModal}
            title={noteForm.editingItem ? t('notes.editNote') : t('notes.addNote')}
            footer={
              <>
                <Button variant="secondary" onClick={noteForm.closeModal}>
                  {t('common.cancel')}
                </Button>
                <Button onClick={handleSaveNote} disabled={!noteForm.formData.title?.trim()}>
                  {t('common.save')}
                </Button>
              </>
            }
          >
            <div className="space-y-4">
              <Input
                label={t('notes.noteTitle')}
                value={noteForm.formData.title || ''}
                onChange={(e) => noteForm.updateField('title', e.target.value)}
                placeholder={t('notes.noteTitlePlaceholder')}
                required
              />

              <Input
                label={t('notes.category')}
                value={noteForm.formData.category || ''}
                onChange={(e) => noteForm.updateField('category', e.target.value)}
                placeholder={t('notes.categoryPlaceholder')}
              />

              <TextArea
                label={t('notes.content')}
                value={noteForm.formData.content || ''}
                onChange={(e) => noteForm.updateField('content', e.target.value)}
                placeholder={t('notes.contentPlaceholder')}
                rows={8}
              />

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('notes.cardColor')}</label>
                <div className="flex gap-2 flex-wrap">
                  {colorOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => noteForm.updateField('color', option.value)}
                      className={`w-12 h-12 rounded-lg border-2 transition-all ${
                        noteForm.formData.color === option.value ? 'border-blue-500 scale-110' : 'border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'
                      }`}
                      style={{ backgroundColor: option.color }}
                      title={option.label}
                    />
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={noteForm.formData.isPinned || false}
                  onChange={(e) => noteForm.updateField('isPinned', e.target.checked)}
                  className="w-4 h-4 text-blue-600 dark:text-blue-400 bg-gray-100 dark:bg-gray-800 border-gray-300 dark:border-gray-600 rounded focus:ring-blue-500"
                />
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('notes.pinToTop')}</span>
              </label>

              <SensitivitySelect
                value={noteForm.formData.sensitivity || 'normal'}
                onChange={(value) => noteForm.updateField('sensitivity', value)}
              />
            </div>
          </Modal>
        </div>
      )}
    </AppLayout>
  );
}
