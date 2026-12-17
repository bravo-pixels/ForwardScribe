import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { generatePDF } from '~/lib/pdf-generator';
import { saveFileAs } from '~/lib/save-file';
import { createEmptyPlan } from '~/lib/session-context';
import { interFonts } from './pdf-test-utils';

vi.mock('~/lib/save-file', () => ({ saveFileAs: vi.fn() }));

describe('generatePDF', () => {
  const confirmUnprintable = vi.fn();
  const generate = (title = 'Test') => generatePDF(createEmptyPlan(title, false), {}, confirmUnprintable);

  beforeEach(() => {
    vi.mocked(saveFileAs).mockReset().mockResolvedValue(true);
    confirmUnprintable.mockReset();
    vi.stubGlobal('fetch', vi.fn(async (path: string) =>
      new Response((path.includes('Bold') ? interFonts.bold : interFonts.regular) as BodyInit)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('offers the rendered PDF through Save As under a dated filename', async () => {
    await expect(generate('Łukasz')).resolves.toBe(true);

    const [filename, bytes] = vi.mocked(saveFileAs).mock.calls[0];
    expect(filename).toMatch(/^forwardscribe-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(confirmUnprintable).not.toHaveBeenCalled();
  });

  // Both ends of the day, so the UTC date is wrong for one of them in any other time zone.
  it.each([[0, 5], [23, 55]])('dates the filename by the local calendar at %i:%i', async (hour, minute) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 9, hour, minute) });
    try {
      await generate();
      expect(vi.mocked(saveFileAs).mock.calls[0][0]).toBe('forwardscribe-2026-01-09.pdf');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports not saved when Save As is canceled', async () => {
    vi.mocked(saveFileAs).mockResolvedValue(false);

    await expect(generate()).resolves.toBe(false);
  });

  it.each([true, false])('asks before saving without a character it cannot print, and does as told (%s)', async (answer) => {
    confirmUnprintable.mockResolvedValue(answer);

    await expect(generate('李 binder')).resolves.toBe(answer);

    expect(confirmUnprintable).toHaveBeenCalledExactlyOnceWith({ characters: ['李'], passages: ['李 binder'] });
    expect(saveFileAs).toHaveBeenCalledTimes(answer ? 1 : 0);
  });
});
