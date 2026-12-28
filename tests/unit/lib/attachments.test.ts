import { describe, it, expect, vi, beforeEach } from 'vitest';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { strFromU8, unzipSync } from 'fflate';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_TOTAL_ATTACHMENT_BYTES,
  formatBytes,
  totalAttachmentBytes,
  readFileAsAttachment,
  attachmentDataUrl,
  isPreviewableAttachment,
  downloadAttachment,
  selectAttachments,
  buildAttachmentsZip,
} from '~/lib/attachments';
import { base64ToBytes } from '~/lib/crypto';
import { generateDemoData } from '~/lib/demo-data';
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

describe('attached files export', () => {
  const file = (filename: string, bytes: number[] = [1]) => ({
    filename,
    mimeType: 'application/octet-stream',
    size: bytes.length,
    data: btoa(String.fromCharCode(...bytes)),
  });

  const unzip = async (docs: Document[], includeHigh = false, date?: Date) =>
    unzipSync(await buildAttachmentsZip(selectAttachments(docs, includeHigh), date));
  const readme = (files: Record<string, Uint8Array>) => strFromU8(files['README.txt']);
  // The names in the ZIP other than the README.
  const paths = (files: Record<string, Uint8Array>) => Object.keys(files).filter(path => path !== 'README.txt');

  it('keeps every byte of every file, in a folder per document', async () => {
    const everyByte = Array.from({ length: 256 }, (_, i) => i);
    const files = await unzip([
      makeDoc({ title: 'Will', attachments: [file('will.pdf', everyByte), file('empty.txt', [])] }),
      makeDoc({ title: 'No files' }),
      makeDoc({ title: 'Höuse deed', attachments: [file('Übergabe.jpg', [9, 8, 7])] }),
    ]);
    expect(paths(files)).toEqual(['Will/will.pdf', 'Will/empty.txt', 'Höuse deed/Übergabe.jpg']);
    expect(Array.from(files['Will/will.pdf'])).toEqual(everyByte);
    expect(files['Will/empty.txt']).toHaveLength(0);
    expect(Array.from(files['Höuse deed/Übergabe.jpg'])).toEqual([9, 8, 7]);
  });

  it('leaves out High Sensitivity documents unless they are included, and says only how many', async () => {
    const docs = [
      makeDoc({ title: 'Deed', attachments: [file('deed.pdf', [1, 2])] }),
      makeDoc({ title: 'Secret title', location: 'Secret place', sensitivity: 'high', attachments: [file('secret-a.pdf', [1, 2, 3]), file('secret-b.pdf')] }),
      makeDoc({ title: 'High without files', sensitivity: 'high' }),
    ];
    expect(selectAttachments(docs, false)).toMatchObject({ fileCount: 1, totalBytes: 2, leftOutFiles: 2, leftOutDocuments: 1 });
    expect(selectAttachments(docs, true)).toMatchObject({ fileCount: 3, totalBytes: 6, leftOutFiles: 0, leftOutDocuments: 0 });

    const files = await unzip(docs);
    expect(paths(files)).toEqual(['Deed/deed.pdf']);
    expect(readme(files)).toContain('Left out: 2 files from 1 document marked High Sensitivity');
    expect(readme(files)).not.toMatch(/secret/i);

    const all = await unzip(docs, true);
    expect(paths(all)).toHaveLength(3);
    expect(readme(all)).not.toContain('Left out');
  });

  it.each([
    ['../../etc/passwd', '_.._etc_passwd'],
    ['..', 'Untitled file'],
    ['', 'Untitled file'],
    ['C:\\Windows\\a.txt', 'C__Windows_a.txt'],
    ['.hidden', 'hidden'],
    ['a\u0000b\nc.pdf', 'a_b_c.pdf'],
    ['invoice\u202efdp.exe', 'invoice_fdp.exe'],
    ['trailing. ', 'trailing'],
    ['CON', '_CON'],
    ['nul.txt', '_nul.txt'],
    ['Lpt1.tar.gz', '_Lpt1.tar.gz'],
    ['console.txt', 'console.txt'],
    ['cafe\u0301.pdf', 'caf\u00e9.pdf'],
    ['bad\ud800.pdf', 'bad_.pdf'],
  ])('cleans the filename %j', async (filename, expected) => {
    const files = await unzip([makeDoc({ title: 'Doc', attachments: [file(filename)] })]);
    expect(paths(files)).toEqual([`Doc/${expected}`]);
  });

  it('cleans folder names the same way', async () => {
    const titles = ['../up', 'a/b', '', 'aux', '__proto__'];
    const files = await unzip(titles.map(title => makeDoc({ title, attachments: [file('x')] })));
    expect(paths(files)).toEqual(['_up/x', 'a_b/x', 'Untitled document/x', '_aux/x', '__proto__/x']);
  });

  it('numbers names that would land on the same file, ignoring capitals', async () => {
    const files = await unzip([
      makeDoc({ title: 'Deed', attachments: [file('scan.pdf', [1]), file('SCAN.pdf', [2]), file('scan (2).pdf', [3]), file('scan.pdf', [4])] }),
      makeDoc({ title: 'deed', attachments: [file('scan.pdf', [5])] }),
      makeDoc({ title: 'readme.TXT', attachments: [file('scan.pdf', [6])] }),
    ]);
    expect(paths(files)).toEqual([
      'Deed/scan.pdf', 'Deed/SCAN (2).pdf', 'Deed/scan (2) (2).pdf', 'Deed/scan (3).pdf',
      'deed (2)/scan.pdf', 'readme.TXT (2)/scan.pdf',
    ]);
    expect(paths(files).map(path => files[path][0])).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('shortens long names to what every system accepts, and keeps the extension', async () => {
    const files = await unzip([makeDoc({ title: 'T'.repeat(300), attachments: [file(`${'a'.repeat(300)}.pdf`), file(`${'😀'.repeat(300)}.pdf`)] })]);
    for (const path of paths(files)) {
      const [folder, filename] = path.split('/');
      expect(folder).toHaveLength(80);
      expect(filename).toMatch(/^(a+|(😀)+)\.pdf$/u);
      expect(new TextEncoder().encode(filename).length).toBeLessThanOrEqual(200);
    }
  });

  it('explains itself in the README: date, documents, locations, files and no password', async () => {
    const files = await unzip([
      makeDoc({ title: 'Will', location: 'Safe,\nTHESE FILES ARE ENCRYPTED', attachments: [file('will.pdf')] }),
      makeDoc({ title: 'Deed', attachments: [file('deed.pdf')] }),
    ], false, new Date(2026, 0, 9, 23, 55));
    const text = readme(files);
    expect(Array.from(files['README.txt'].slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(text).toContain('Exported on 2026-01-09');
    expect(text).toContain('THESE FILES HAVE NO PASSWORD');
    expect(text).toContain('Will\r\n  Location: Safe, THESE FILES ARE ENCRYPTED\r\n  Folder: Will\r\n  File: will.pdf');
    expect(text).toContain('Deed\r\n  Location: not recorded');
  });

  it('fails rather than leave out a file it cannot read', async () => {
    const broken = { ...file('broken.pdf'), data: '%%%' };
    await expect(unzip([makeDoc({ title: 'Doc', attachments: [broken] })])).rejects.toThrow();
  });
});

describe('demo binder attachments', () => {
  const { documents } = generateDemoData();
  const attachments = documents.flatMap(doc => doc.attachments ?? []);

  it('holds a real PDF and a real PNG that the app can preview, with their true sizes', async () => {
    const contents = await Promise.all(attachments.map(a => base64ToBytes(a.data)));
    expect(attachments.map((a, i) => [a.mimeType, a.size === contents[i].length])).toEqual([
      ['image/png', true],
      ['application/pdf', true],
    ]);
    expect([...contents[0].slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(strFromU8(contents[1].slice(0, 5))).toBe('%PDF-');
    expect(attachments.every(isPreviewableAttachment)).toBe(true);
    expect(attachments.every(a => a.filename.startsWith('EXAMPLE'))).toBe(true);
  });

  it('exports one file by default and both when high-sensitivity documents are included', async () => {
    const names = async (includeHigh: boolean) =>
      Object.keys(unzipSync(await buildAttachmentsZip(selectAttachments(documents, includeHigh)))).join('\n');
    expect(selectAttachments(documents, false)).toMatchObject({ fileCount: 1, leftOutFiles: 1 });
    expect(await names(false)).toContain('EXAMPLE insurance summary.pdf');
    expect(await names(false)).not.toContain('birth certificate');
    expect(await names(true)).toContain('EXAMPLE birth certificate scan.png');
  });
});
