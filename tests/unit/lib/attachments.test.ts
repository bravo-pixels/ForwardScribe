import { describe, it, expect, vi, beforeEach } from 'vitest';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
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
import { base64ToBytes } from '~/lib/crypto';
import type { Document } from '~/types';

vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn() }));

function makeDoc(overrides: Partial<Document> = {}): Document {
  return {
    id: crypto.randomUUID(),
    title: 'Untitled',
    locationType: 'physical',
    location: '',
    details: '',
    notes: '',
    sensitivity: 'normal',
    ...overrides,
  };
}

describe('attachments', () => {
  describe('formatBytes', () => {
    it('formats small byte counts as-is', () => {
      expect(formatBytes(0)).toBe('0 B');
      expect(formatBytes(500)).toBe('500 B');
    });

    it('formats larger sizes with the appropriate unit', () => {
      expect(formatBytes(2048)).toBe('2.0 KB');
      expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
      expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2.0 GB');
    });
  });

  describe('totalAttachmentBytes', () => {
    it('sums attachment sizes across documents and within a single document with several attachments', () => {
      const docs = [
        makeDoc({ attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', size: 1000, data: '' }] }),
        makeDoc(),
        makeDoc({
          attachments: [
            { filename: 'b.jpg', mimeType: 'image/jpeg', size: 2000, data: '' },
            { filename: 'c.png', mimeType: 'image/png', size: 500, data: '' },
          ],
        }),
      ];
      expect(totalAttachmentBytes(docs)).toBe(3500);
    });

    it('returns 0 for an empty document list', () => {
      expect(totalAttachmentBytes([])).toBe(0);
    });
  });

  describe('readFileAsAttachment', () => {
    it('reads a File into a DocumentAttachment that round-trips through base64', async () => {
      const originalBytes = new TextEncoder().encode('hello attachment world');
      const file = new File([originalBytes], 'note.txt', { type: 'text/plain' });

      const attachment = await readFileAsAttachment(file);

      expect(attachment.filename).toBe('note.txt');
      expect(attachment.mimeType).toBe('text/plain');
      expect(attachment.size).toBe(originalBytes.length);

      const decoded = await base64ToBytes(attachment.data);
      expect(new TextDecoder().decode(decoded)).toBe('hello attachment world');
    });

    it('falls back to a generic MIME type when the browser reports none', async () => {
      const file = new File([new Uint8Array([1, 2, 3])], 'mystery', { type: '' });
      const attachment = await readFileAsAttachment(file);
      expect(attachment.mimeType).toBe('application/octet-stream');
    });
  });

  describe('attachmentDataUrl', () => {
    it('builds a data: URL from the mime type and base64 payload', () => {
      const url = attachmentDataUrl({ filename: 'x.png', mimeType: 'image/png', size: 3, data: 'QUJD' });
      expect(url).toBe('data:image/png;base64,QUJD');
    });
  });

  describe('isPreviewableAttachment', () => {
    it('treats images and PDFs as previewable', () => {
      expect(isPreviewableAttachment({ filename: 'a', mimeType: 'image/png', size: 1, data: '' })).toBe(true);
      expect(isPreviewableAttachment({ filename: 'a', mimeType: 'application/pdf', size: 1, data: '' })).toBe(true);
    });

    it('treats other file types as not previewable', () => {
      expect(isPreviewableAttachment({ filename: 'a', mimeType: 'application/msword', size: 1, data: '' })).toBe(false);
    });
  });

  describe('downloadAttachment', () => {
    beforeEach(() => {
      vi.mocked(save).mockReset();
      vi.mocked(writeFile).mockReset();
    });

    // Regression coverage: an earlier version decoded to a Blob and clicked a hidden
    // <a download> link, which silently saved to the default Downloads folder with no
    // prompt and no way to pick a destination. This now goes through a native "Save
    // As" dialog (tauri-plugin-dialog's save()) and writes via tauri-plugin-fs's
    // writeFile — both mocked above since neither runs outside a real Tauri webview.
    it('opens a save dialog defaulting to the attachment filename, then writes the decoded bytes to the chosen path', async () => {
      vi.mocked(save).mockResolvedValue('/Users/test/Desktop/deed.pdf');
      const attachment = { filename: 'deed.pdf', mimeType: 'application/pdf', size: 4, data: 'QUJDRA==' };

      await downloadAttachment(attachment);

      expect(save).toHaveBeenCalledWith({ defaultPath: 'deed.pdf' });
      expect(writeFile).toHaveBeenCalledTimes(1);
      const [path, bytes] = vi.mocked(writeFile).mock.calls[0];
      expect(path).toBe('/Users/test/Desktop/deed.pdf');
      expect(new TextDecoder().decode(bytes as Uint8Array)).toBe('ABCD');
    });

    it('does nothing if the user cancels the save dialog', async () => {
      vi.mocked(save).mockResolvedValue(null);
      const attachment = { filename: 'deed.pdf', mimeType: 'application/pdf', size: 4, data: 'QUJDRA==' };

      await downloadAttachment(attachment);

      expect(writeFile).not.toHaveBeenCalled();
    });
  });

  describe('size cap constants', () => {
    it('keeps the total cap larger than the per-file cap', () => {
      expect(MAX_TOTAL_ATTACHMENT_BYTES).toBeGreaterThan(MAX_ATTACHMENT_BYTES);
    });
  });
});
