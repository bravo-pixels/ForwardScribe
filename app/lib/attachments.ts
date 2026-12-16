import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import type { Document, DocumentAttachment } from '~/types';
import { blobToBase64, base64ToBytes } from './crypto';

// Caps assume Phase 10 Part A (native base64 + raw-byte IPC) has shipped — see
// PLAN.md's Phase 10 Part B, task 2. If that optimization is ever reverted, these
// should drop back to the pre-optimization caps documented there (5 MB / 25 MB).
// Per-file, not per-document: a document may hold several attachments.
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_ATTACHMENT_BYTES = 100 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

function sumAttachmentBytes(attachments: DocumentAttachment[] | undefined): number {
  return (attachments ?? []).reduce((sum, a) => sum + a.size, 0);
}

// Sum of every document's attachment sizes in the plan. Callers enforcing the total
// cap on a new upload should subtract the on-disk size of the document being edited
// first, then add back whatever's currently staged in its (unsaved) form state.
export function totalAttachmentBytes(documents: Document[]): number {
  return documents.reduce((sum, doc) => sum + sumAttachmentBytes(doc.attachments), 0);
}

export async function readFileAsAttachment(file: File): Promise<DocumentAttachment> {
  return {
    filename: file.name,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
    data: await blobToBase64(file),
  };
}

export function attachmentDataUrl(attachment: DocumentAttachment): string {
  return `data:${attachment.mimeType};base64,${attachment.data}`;
}

export function isPreviewableAttachment(attachment: DocumentAttachment): boolean {
  return attachment.mimeType.startsWith('image/') || attachment.mimeType === 'application/pdf';
}

// Opens a native "Save As" dialog and writes the decrypted attachment bytes to
// wherever the user picks, using tauri-plugin-fs's write_file command.
//
// This superseded an earlier version that decoded to a Blob and clicked a hidden
// <a download> link — that approach silently downloaded to the default Downloads
// folder with no prompt, which was confusing (no visible confirmation, no way to
// choose a destination or catch an accidental overwrite of a same-named file). The
// original PLAN.md draft of this task scoped it to "standard web APIs, no new Tauri
// capability" specifically to avoid touching the capabilities file; a real Save As
// dialog was a deliberate, explicit decision to cross that line, not scope creep.
//
// Capability note (the guardrail to preserve): `fs:allow-write-file` in
// src-tauri/capabilities/default.json has NO pre-configured path scope — Tauri
// enforces *which command* is allowed, not *which paths*. The safety boundary here is
// behavioral, not permission-level: this function must only ever call writeFile with
// a path that came back from save() itself, never a path built from vault content,
// imported data, or any other untrusted source. Any future feature that also needs
// filesystem access should get its own deliberate review of what paths it can target,
// the same way this one did — do not casually widen this to fs:default or fs:write-all
// just because the plugin is already a dependency.
export async function downloadAttachment(attachment: DocumentAttachment): Promise<void> {
  const path = await save({ defaultPath: attachment.filename });
  if (!path) return; // user canceled the dialog

  const bytes = await base64ToBytes(attachment.data);
  await writeFile(path, bytes);
}
