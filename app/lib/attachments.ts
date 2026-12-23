import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { strToU8, zipSync } from 'fflate';
import type { Document, DocumentAttachment } from '~/types';
import { blobToBase64, base64ToBytes } from './crypto';
import { localDateStamp } from './local-date';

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

// Which attached files an export takes. A document marked High Sensitivity is left out with
// all its files unless includeHigh is set, the same rule and the same choice as the PDF's.
export interface AttachmentSelection {
  documents: Document[];
  fileCount: number;
  totalBytes: number;
  leftOutFiles: number;
  leftOutDocuments: number;
}

export function selectAttachments(documents: Document[], includeHigh: boolean): AttachmentSelection {
  const countFiles = (docs: Document[]) => docs.reduce((sum, doc) => sum + (doc.attachments?.length ?? 0), 0);
  const withFiles = documents.filter(doc => (doc.attachments?.length ?? 0) > 0);
  const included = withFiles.filter(doc => doc.sensitivity !== 'high' || includeHigh);
  const leftOut = withFiles.filter(doc => !included.includes(doc));
  return {
    documents: included,
    fileCount: countFiles(included),
    totalBytes: totalAttachmentBytes(included),
    leftOutFiles: countFiles(leftOut),
    leftOutDocuments: leftOut.length,
  };
}

// Names in the ZIP come from the vault, which another person may have written, and they're
// unpacked on a Mac, Windows or Linux. Neither limit can be exceeded by a number added later.
const MAX_NAME_CHARACTERS = 80;
const MAX_NAME_BYTES = 200;

// Slashes, characters Windows refuses, control characters, broken surrogates, and the marks
// that reverse text direction, which can disguise an extension.
const UNSAFE_CHARACTERS = /[/\\:*?"<>|\p{Cc}\p{Cs}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)/i;

function splitExtension(name: string): [stem: string, extension: string] {
  const [, stem, extension] = /^(.+)(\.[^.\s]{1,10})$/u.exec(name) ?? [];
  return stem ? [stem, extension] : [name, ''];
}

function shorten(text: string, reservedLength: number): string {
  const characters = Array.from(text).slice(0, MAX_NAME_CHARACTERS - reservedLength);
  while (strToU8(characters.join('')).length > MAX_NAME_BYTES - reservedLength * 4) characters.pop();
  return characters.join('');
}

function safeName(name: string, fallback: string, keepExtension: boolean): string {
  const cleaned = name.normalize('NFC').replace(UNSAFE_CHARACTERS, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  const [stem, extension] = keepExtension ? splitExtension(cleaned) : [cleaned, ''];
  const short = shorten(stem, extension.length).replace(/[.\s]+$/, '') + extension;
  if (!short) return fallback;
  return WINDOWS_RESERVED.test(short) ? `_${short}` : short;
}

// Macs and Windows treat names that differ only in capitals as the same file.
function uniqueName(name: string, taken: Set<string>, keepExtension: boolean): string {
  const [stem, extension] = keepExtension ? splitExtension(name) : [name, ''];
  let candidate = name;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${extension}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

const README_NAME = 'README.txt';

const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

// One line, so nothing typed in the binder can pass for a line of the README's own.
const oneLine = (text: string) => text.replace(/[\s\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();

// The files themselves plus a README.txt, uncompressed, because scans and photos barely
// shrink. Not encrypted, like the PDF: it's for people who can't open ForwardScribe.
export async function buildAttachmentsZip(selection: AttachmentSelection, date: Date = new Date()): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const listing: string[] = [];
  const folders = new Set([README_NAME.toLowerCase()]);

  for (const doc of selection.documents) {
    const folder = uniqueName(safeName(doc.title, 'Untitled document', false), folders, false);
    listing.push('', oneLine(doc.title) || 'Untitled document', `  Location: ${oneLine(doc.location) || 'not recorded'}`, `  Folder: ${folder}`);
    const filenames = new Set<string>();
    for (const attachment of doc.attachments ?? []) {
      const filename = uniqueName(safeName(attachment.filename, 'Untitled file', true), filenames, true);
      files[`${folder}/${filename}`] = await base64ToBytes(attachment.data);
      listing.push(`  File: ${filename}`);
    }
  }

  const leftOut = selection.leftOutFiles > 0
    ? ['', `Left out: ${counted(selection.leftOutFiles, 'file')} from ${counted(selection.leftOutDocuments, 'document')} marked High Sensitivity in ForwardScribe.`]
    : [];
  const readme = [
    'Files attached to documents in ForwardScribe',
    `Exported on ${localDateStamp(date)}`,
    '',
    'THESE FILES HAVE NO PASSWORD',
    "This ZIP isn't encrypted, and neither is the PDF that ForwardScribe makes. Anyone who",
    'gets either one can read it.',
    "- Keep it on an encrypted drive, or print what matters and lock the printouts away.",
    "- Don't put it in a synced or shared folder, and don't send it by ordinary email or chat.",
    '- When you make a new one, delete the old copies and empty the Trash.',
    '',
    'WHAT IS IN IT',
    'Each folder holds the files of one document. The location is where that document is kept.',
    ...listing,
    ...leftOut,
    '',
  ].join('\r\n');
  // The byte order mark makes TextEdit and Notepad read accented letters correctly.
  files[README_NAME] = strToU8(`\ufeff${readme}`);

  return zipSync(files, { level: 0, mtime: date });
}
