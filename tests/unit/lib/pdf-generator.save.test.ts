import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generatePDF } from '~/lib/pdf-generator';
import { saveFileAs } from '~/lib/save-file';
import { createEmptyPlan } from '~/lib/session-context';

vi.mock('~/lib/save-file', () => ({ saveFileAs: vi.fn() }));

describe('generatePDF', () => {
  beforeEach(() => {
    vi.mocked(saveFileAs).mockReset();
  });

  it('offers the rendered PDF through Save As under a dated filename', async () => {
    vi.mocked(saveFileAs).mockResolvedValue(true);

    await expect(generatePDF(createEmptyPlan('Test', false))).resolves.toBe(true);

    const [filename, bytes] = vi.mocked(saveFileAs).mock.calls[0];
    expect(filename).toMatch(/^forwardscribe-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  });

  it('reports not saved when Save As is canceled', async () => {
    vi.mocked(saveFileAs).mockResolvedValue(false);

    await expect(generatePDF(createEmptyPlan('Test', false))).resolves.toBe(false);
  });
});
