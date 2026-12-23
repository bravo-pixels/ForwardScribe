import { useEffect, useRef, useState } from 'react';
import { AppLayout } from '~/components/AppLayout';
import { Card } from '~/components/Card';
import { Button } from '~/components/Button';
import { Input } from '~/components/Input';
import { Modal } from '~/components/Modal';
import { PassphraseStrengthMeter } from '~/components/PassphraseStrengthMeter';
import { WarningBanner } from '~/components/WarningBanner';
import { ensurePlanStructure, useSession } from '~/lib/session-context';
import { useLanguage } from '~/lib/language-context';
import { encryptPlan, decryptPlan, PBKDF2_ITERATIONS_LEGACY } from '~/lib/crypto';
import { composePassphrase, findPassphraseProblem, tryPassphraseForms, MIN_PASSPHRASE_LENGTH } from '~/lib/passphrase';
import { saveFileAs } from '~/lib/save-file';
import { buildAttachmentsZip, formatBytes, selectAttachments } from '~/lib/attachments';
import { localDateStamp } from '~/lib/local-date';
import { DecryptFailureHelp } from '~/components/DecryptFailureHelp';
import { confirmAction } from '~/lib/confirm-action';
import { archiveVault } from '~/lib/vault-storage';
import { message } from '@tauri-apps/plugin-dialog';
import { validatePlanSchema } from '~/lib/validation';
import { generatePDF, countHighSensitivity, describeExportChoices, EXPORT_SECTIONS, type ExportSection, type HighSensitivityInclusions, type UnprintableText } from '~/lib/pdf-generator';
import type { EncryptedData, Plan } from '~/types';

import { AlertTriangle } from 'lucide-react';

// Keep the native dialog a readable size.
const MAX_PASSAGES_SHOWN = 5;
const MAX_CHARACTERS_SHOWN = 20;

export default function Export() {
  const { plan, isEncrypted, savePlan, hasUnsavedChanges, vaultIterations, isCurrentPassphrase } = useSession();
  const { t } = useLanguage();
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [confirmExportPassphrase, setConfirmExportPassphrase] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [inclusions, setInclusions] = useState<HighSensitivityInclusions>({});
  const [loading, setLoading] = useState(false);
  const [exportingFiles, setExportingFiles] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const messageRef = useRef<HTMLDivElement>(null);

  // Messages show at the top of this long page, and its buttons are further down. An open
  // modal shows its own errors.
  useEffect(() => {
    if ((success || error) && !isExportModalOpen && !isImportModalOpen) {
      messageRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [success, error, isExportModalOpen, isImportModalOpen]);

  const handleExportEncryptedJSON = async () => {
    if (!exportPassphrase) {
      setError(t('export.errors.passphraseRequired'));
      return;
    }

    // A mistyped passphrase would produce a backup nobody can ever restore.
    if (exportPassphrase !== confirmExportPassphrase) {
      setError(t('export.errors.passphraseMismatch'));
      return;
    }

    // The binder's own passphrase may be from before this rule, and must stay usable here.
    const problem = isCurrentPassphrase(exportPassphrase) ? null : findPassphraseProblem(exportPassphrase);
    if (problem) {
      setError(t(`passphrase.${problem}`, { min: MIN_PASSPHRASE_LENGTH }));
      return;
    }

    setLoading(true);
    setError('');

    try {
      if (!plan) return;
      // Backups use the vault's own round count, so before the vault is upgraded they
      // stay version 1 and can be restored by versions before 1.3.0.
      const iterations = vaultIterations ?? PBKDF2_ITERATIONS_LEGACY;
      const encryptedData = await encryptPlan(plan, composePassphrase(exportPassphrase), iterations);
      const jsonData = JSON.stringify({
        version: iterations === PBKDF2_ITERATIONS_LEGACY ? 1 : 2,
        exportedAt: new Date().toISOString(),
        data: encryptedData,
      }, null, 2);

      const saved = await saveFileAs(`forwardscribe-encrypted-${localDateStamp()}.json`, new TextEncoder().encode(jsonData));
      if (!saved) return;

      // The backup is already written, so it isn't a failure if this log entry can't be.
      // Someone may well be making one because the vault can't be saved.
      await savePlan(plan, 'export_json', 'Exported encrypted JSON backup').catch((err) => {
        console.error('Failed to log the backup:', err);
      });

      setSuccess(t('export.success.encryptedExported'));
      setIsExportModalOpen(false);
      setExportPassphrase('');
      setConfirmExportPassphrase('');
    } catch (err) {
      setError(t('export.errors.exportFailed'));
    } finally {
      setLoading(false);
    }
  };

  const sectionLabel = (section: ExportSection) => t(`navigation.${section}`);

  const confirmUnprintable = async ({ characters, passages }: UnprintableText) => {
    const shown = passages.slice(0, MAX_PASSAGES_SHOWN).map((passage) => {
      const start = Array.from(passage.replace(/\s+/g, ' '));
      return `• ${start.length > 60 ? `${start.slice(0, 60).join('')}…` : start.join('')}`;
    });
    if (passages.length > shown.length) {
      shown.push(t('export.unprintable.more', { count: passages.length - shown.length }));
    }
    return await confirmAction(t('export.unprintable.confirm', {
      characters: characters.slice(0, MAX_CHARACTERS_SHOWN).join(' ') + (characters.length > MAX_CHARACTERS_SHOWN ? ' …' : ''),
      passages: shown.join('\n'),
    }));
  };

  const handleExportPDF = async () => {
    setError('');
    setSuccess('');

    try {
      if (!plan) return;
      const saved = await generatePDF(plan, inclusions, confirmUnprintable);
      if (!saved) return;

      const { details, changes } = describeExportChoices(countHighSensitivity(plan), inclusions, sectionLabel);
      const updatedPlan = { ...plan, lastPdfExport: new Date().toISOString() };
      // As with a backup, the PDF is already written.
      await savePlan(updatedPlan, 'export_pdf', details, changes.length > 0 ? changes : undefined).catch((err) => {
        console.error('Failed to log the PDF export:', err);
      });
      setSuccess(t('export.success.pdfExported'));
    } catch (err) {
      setError(t('export.errors.pdfFailed'));
    }
  };

  const attachments = plan ? selectAttachments(plan.documents, inclusions.documents === true) : null;
  const hasAttachments = attachments !== null && attachments.fileCount + attachments.leftOutFiles > 0;
  const fileCount = (count: number) =>
    count === 1 ? t('export.attachments.fileOne') : t('export.attachments.fileOther', { count });

  const handleExportAttachments = async () => {
    if (!plan || !attachments) return;
    setExportingFiles(true);
    setError('');
    setSuccess('');

    try {
      const zip = await buildAttachmentsZip(attachments);
      const saved = await saveFileAs(`forwardscribe-attachments-${localDateStamp()}.zip`, zip);
      if (!saved) return;

      // Counts only: filenames stay out of the audit log. As with a backup, the ZIP is already written.
      const files = (count: number) => `${count} attached ${count === 1 ? 'file' : 'files'}`;
      const leftOut = attachments.leftOutFiles > 0 ? ` (${attachments.leftOutFiles} high-sensitivity left out)` : '';
      await savePlan(plan, 'export_attachments', `Exported ${files(attachments.fileCount)}${leftOut}`).catch((err) => {
        console.error('Failed to log the attached files export:', err);
      });
      setSuccess(t('export.success.attachmentsExported'));
    } catch (err) {
      setError(t('export.errors.attachmentsFailed'));
    } finally {
      setExportingFiles(false);
    }
  };

  const handleImport = async () => {
    if (!importFile || !importPassphrase) {
      setError(t('export.errors.importFileMissing'));
      return;
    }

    // The copy kept in rejected/ is of the vault on disk, which doesn't have them.
    if (hasUnsavedChanges) {
      setError(t('export.errors.unsavedChanges'));
      return;
    }

    setLoading(true);
    setError('');

    try {
      const fileContent = await importFile.text();
      const jsonData = JSON.parse(fileContent);

      if (!jsonData.data || !jsonData.data.encrypted) {
        throw new Error(t('export.errors.invalidBackupFormat'));
      }

      // Version 1 backups (before 1.3.0) don't record a round count; version 2 does.
      const backupVersion = jsonData.version ?? 1;
      if (backupVersion !== 1 && backupVersion !== 2) {
        throw new Error(t('export.errors.backupFromNewerVersion'));
      }
      if (backupVersion === 2 && typeof jsonData.data.iterations !== 'number') {
        throw new Error(t('export.errors.invalidBackupFormat'));
      }
      const encryptedData: EncryptedData = {
        encrypted: jsonData.data.encrypted,
        iv: jsonData.data.iv,
        salt: jsonData.data.salt,
        iterations: backupVersion === 2 ? jsonData.data.iterations : undefined,
      };
      const importedPlan = await tryPassphraseForms(importPassphrase, (form) => decryptPlan(encryptedData, form));

      const validation = validatePlanSchema(importedPlan);
      if (!validation.valid) {
        throw new Error(`Invalid plan data:\n${validation.errors.join('\n')}`);
      }

      // Fills in what an older backup lacks. The rest of the app, the PDF included, relies on it.
      let restoredPlan: Plan;
      try {
        restoredPlan = ensurePlanStructure(importedPlan);
      } catch {
        throw new Error(t('export.errors.invalidBackupFormat'));
      }

      if (!(await confirmAction(t('export.replaceConfirm')))) {
        setLoading(false);
        return;
      }

      try {
        await archiveVault();
      } catch (archiveErr) {
        setError(t('export.errors.archiveFailed'));
        return;
      }

      const planWithImportLog = { ...restoredPlan };
      planWithImportLog.auditLogs = [...planWithImportLog.auditLogs, {
        id: crypto.randomUUID(),
        action: 'import_json',
        details: 'Imported plan from JSON backup',
        timestamp: new Date().toISOString()
      }];

      try {
        await savePlan(planWithImportLog, undefined, undefined, undefined, { keepIfNotSaved: false });
      } catch (saveErr) {
        setError(t('export.errors.restoreNotSaved'));
        return;
      }

      // A restore never changes whether the binder is encrypted, so say so when it isn't:
      // the backup may have come from one that was.
      const withEncryptionNote = (text: string) =>
        isEncrypted ? text : `${text} ${t('export.restoredUnencrypted')}`;

      setSuccess(withEncryptionNote(t('export.importSuccess')));
      setIsImportModalOpen(false);
      setImportPassphrase('');
      setImportFile(null);

      await message(withEncryptionNote(t('export.restoreCompleteMessage', { file: importFile.name })), {
        title: t('export.restoreCompleteTitle'),
        kind: 'info',
      }).catch((err) => console.error('Failed to show the restore confirmation:', err));
    } catch (err) {
      if (err instanceof Error && err.message.includes('Invalid plan data')) {
        setError(err.message);
      } else if (err instanceof Error && err.message.includes(t('export.errors.invalidBackupFormat'))) {
        setError(err.message);
      } else if (err instanceof SyntaxError) {
        setError(t('export.errors.invalidJSON'));
      } else {
        setError(err instanceof Error ? err.message : t('export.errors.importError'));
      }
    } finally {
      setLoading(false);
    }
  };

  const highSensitivityCounts = plan ? countHighSensitivity(plan) : null;
  const sectionsWithHighSensitivity = highSensitivityCounts
    ? EXPORT_SECTIONS.filter(section => highSensitivityCounts[section] > 0)
    : [];

  return (
    <AppLayout>
      {plan && (
      <div className="space-y-4 sm:space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{t('export.title')}</h1>
          <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400">
            {t('export.description')}
          </p>
        </div>

        {success && (
          <div ref={messageRef} className="p-4 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg text-green-800 dark:text-green-200">
            {success}
          </div>
        )}

        {error && (
          <div ref={success ? undefined : messageRef} className="p-4 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        <Card title={t('export.pdfExport')}>
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t('export.pdfDescription')}
            </p>

            <WarningBanner type="info">
              <strong>{t('export.whatsIncluded')}</strong>
              <ul className="list-disc list-inside mt-2 space-y-1">
                <li>{t('export.includeItem1')}</li>
                <li>{t('export.includeItem2')}</li>
                <li>{t('export.includeItem3')}</li>
                <li>{t('export.includeItem4')}</li>
                <li>{t('export.includeItem5')}</li>
                <li>{t('export.includeItem6')}</li>
                <li>{t('export.includeItem7')}</li>
              </ul>
            </WarningBanner>

            <WarningBanner type="warning">
              <strong>{t('export.pdfWarning')}</strong> {t('export.pdfWarningText')}
              <p className="mt-2 font-semibold">{t('export.pdfHandling')}</p>
              <ul className="list-disc list-inside mt-1 space-y-1">
                <li>{t('export.pdfHandling1')}</li>
                <li>{t('export.pdfHandling2')}</li>
                <li>{t('export.pdfHandling3')}</li>
                <li>{t('export.pdfHandling4')}</li>
              </ul>
            </WarningBanner>

            {highSensitivityCounts && sectionsWithHighSensitivity.length > 0 && (
              <div className="bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0">
                    <AlertTriangle className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-yellow-900 dark:text-yellow-100">{t('export.highSensitivity.title')}</p>
                    <p className="text-sm text-yellow-800 dark:text-yellow-200 mt-1">{t('export.highSensitivity.description')}</p>
                    {attachments && hasAttachments && sectionsWithHighSensitivity.includes('documents') && (
                      <p className="text-sm text-yellow-800 dark:text-yellow-200 mt-1">{t('export.highSensitivity.attachments')}</p>
                    )}
                    <ul className="mt-3 space-y-2">
                      {sectionsWithHighSensitivity.map(section => {
                        const count = highSensitivityCounts[section];
                        const included = inclusions[section] === true;
                        return (
                          <li
                            key={section}
                            data-testid={`high-sensitivity-${section}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-yellow-200 dark:border-yellow-800 bg-white dark:bg-gray-900 px-3 py-2"
                          >
                            <span className="text-sm text-gray-800 dark:text-gray-200">
                              <strong>{sectionLabel(section)}</strong>
                              {': '}
                              {count === 1 ? t('export.highSensitivity.countOne') : t('export.highSensitivity.countOther', { count })}
                              {' '}
                              {included ? t('export.highSensitivity.willBeIncluded') : t('export.highSensitivity.willBeExcluded')}
                            </span>
                            <label className="flex items-center gap-2 flex-shrink-0">
                              <input
                                type="checkbox"
                                id={`include-high-${section}`}
                                checked={included}
                                onChange={(e) => setInclusions(prev => ({ ...prev, [section]: e.target.checked }))}
                                className="rounded border-gray-300 dark:border-gray-600"
                              />
                              <span className="text-sm text-gray-700 dark:text-gray-300">
                                {t('export.highSensitivity.includeAnyway')}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            <Button onClick={handleExportPDF} className="w-full">
              {t('export.generatePDF')}
            </Button>
          </div>
        </Card>

        {attachments && hasAttachments && (
          <Card title={t('export.attachments.title')}>
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {t('export.attachments.description')}
              </p>

              <div data-testid="attachments-summary" className="text-sm text-gray-800 dark:text-gray-200">
                <p className="font-semibold">
                  {t('export.attachments.summary', { files: fileCount(attachments.fileCount), size: formatBytes(attachments.totalBytes) })}
                </p>
                {attachments.leftOutFiles > 0 && (
                  <p className="mt-1">{t('export.attachments.leftOut', { files: fileCount(attachments.leftOutFiles) })}</p>
                )}
              </div>

              <WarningBanner type="warning">
                <strong>{t('export.pdfWarning')}</strong> {t('export.attachments.warningText')}
                <p className="mt-2 font-semibold">{t('export.pdfHandling')}</p>
                <ul className="list-disc list-inside mt-1 space-y-1">
                  <li>{t('export.attachments.handling1')}</li>
                  <li>{t('export.attachments.handling2')}</li>
                  <li>{t('export.attachments.handling3')}</li>
                </ul>
              </WarningBanner>

              <Button onClick={handleExportAttachments} disabled={exportingFiles || attachments.fileCount === 0} className="w-full">
                {exportingFiles ? t('export.attachments.exporting') : t('export.attachments.button')}
              </Button>
            </div>
          </Card>
        )}

        <Card title={t('export.encryptedBackup')}>
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t('export.encryptedDescription')}
            </p>

            <WarningBanner type="warning">
              <strong>{t('export.encryptedFileWarning')}</strong> {t('export.encryptedFileWarningText')}
            </WarningBanner>

            <Button onClick={() => { setIsExportModalOpen(true); setExportPassphrase(''); setConfirmExportPassphrase(''); setError(''); setSuccess(''); }} className="w-full">
              {t('export.createBackup')}
            </Button>
          </div>
        </Card>

        <Card title={t('export.importBackup')}>
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t('export.importDescription')}
            </p>

            <WarningBanner type="error">
              <strong>{t('export.importWarningShort')}</strong> {t('export.importWarningTextShort')}
            </WarningBanner>

            <Button onClick={() => { setIsImportModalOpen(true); setImportPassphrase(''); setImportFile(null); setError(''); setSuccess(''); }} variant="secondary" className="w-full">
              {t('export.selectBackupFile')}
            </Button>
          </div>
        </Card>

        <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-6">
          <h3 className="font-semibold text-blue-900 dark:text-blue-100 mb-2">{t('export.recommendations.title')}</h3>
          <ul className="text-sm text-blue-800 dark:text-blue-200 space-y-2 list-disc list-inside">
            <li>{t('export.recommendations.item1')}</li>
            <li>{t('export.recommendations.item2')}</li>
            <li>{t('export.recommendations.item3')}</li>
            <li>{t('export.recommendations.item4')}</li>
            <li>{t('export.recommendations.item5')}</li>
          </ul>
        </div>

        <Modal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          title={t('export.modal.exportTitle')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setIsExportModalOpen(false)}>
                {t('export.modal.cancel')}
              </Button>
              <Button onClick={handleExportEncryptedJSON} disabled={loading}>
                {loading ? t('export.modal.exporting') : t('export.modal.export')}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t('export.modal.exportDescription')}
            </p>

            <div>
              <Input
                label={t('export.modal.exportPassphraseLabel')}
                type="password"
                value={exportPassphrase}
                onChange={(e) => setExportPassphrase(e.target.value)}
                placeholder={t('export.modal.exportPassphrasePlaceholder')}
                helpText={t('export.modal.exportPassphraseHelp')}
                revealable
                required
              />
              {!isCurrentPassphrase(exportPassphrase) && <PassphraseStrengthMeter passphrase={exportPassphrase} />}
            </div>

            <Input
              label={t('export.modal.confirmExportPassphraseLabel')}
              type="password"
              value={confirmExportPassphrase}
              onChange={(e) => setConfirmExportPassphrase(e.target.value)}
              placeholder={t('export.modal.confirmExportPassphrasePlaceholder')}
              revealable
              required
            />

            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
          </div>
        </Modal>

        <Modal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          title={t('export.modal.importTitle')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setIsImportModalOpen(false)}>
                {t('export.modal.cancel')}
              </Button>
              <Button onClick={handleImport} disabled={loading || !importFile}>
                {loading ? t('export.modal.importing') : t('export.modal.import')}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                {t('export.modal.backupFileLabel')}
              </label>
              <input
                type="file"
                accept=".json"
                onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-gray-500 dark:text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-blue-50 dark:file:bg-blue-950 file:text-blue-700 dark:file:text-blue-300 hover:file:bg-blue-100 dark:hover:file:bg-blue-900"
              />
            </div>

            <Input
              label={t('export.modal.passphraseLabel')}
              type="password"
              value={importPassphrase}
              onChange={(e) => setImportPassphrase(e.target.value)}
              placeholder={t('export.modal.passphrasePlaceholder')}
              revealable
              required
            />

            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            <DecryptFailureHelp message={error} />

            <WarningBanner type="error">
              <strong>{t('export.modal.importWarning')}</strong> {t('export.modal.importWarningText')}
            </WarningBanner>
          </div>
        </Modal>
      </div>
      )}
    </AppLayout>
  );
}
