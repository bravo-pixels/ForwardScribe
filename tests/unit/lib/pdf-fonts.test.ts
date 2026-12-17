import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildPDF as buildPDFWith } from '~/lib/pdf-generator';
import { loadPdfFonts } from '~/lib/pdf-fonts';
import { createEmptyPlan } from '~/lib/session-context';
import type { SensitivityLevel } from '~/types';
import { buildPDF, interFonts, pdfText } from './pdf-test-utils';

const planWithNote = (title: string, sensitivity: SensitivityLevel = 'normal') => {
  const plan = createEmptyPlan('Test', false);
  // The title prints in bold and the content in regular.
  plan.notes = [{ id: 'n1', title, content: title, category: '', dateCreated: '', dateModified: '', isPinned: false, color: '', sensitivity }];
  return plan;
};
const printed = (title: string) => pdfText(buildPDF(planWithNote(title))).split('\n').filter(line => line !== 'Test');

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('6: names in the PDF', () => {
  it.each([
    ['Polish', 'Łukasz Żółć'],
    ['Czech and Turkish', 'Dvořák Şişli İğdır'],
    ['Vietnamese', 'Nguyễn Thị Hằng'],
    ['Russian', 'Мария Иванова'],
    ['Ukrainian', 'Їжак Ґалаґан'],
    ['Greek', 'Ελένη Παπαδοπούλου'],
    ['Western European', 'José Müller Ærø'],
    ['punctuation and currency', '“Quoted” ‘text’ – 10 € → £5 ₴'],
  ])('prints %s', (_, name) => {
    expect(printed(name)).toEqual(expect.arrayContaining([`• ${name}`, name]));
    expect(buildPDF(planWithNote(name)).unprintable).toEqual({ characters: [], passages: [] });
  });

  it('prints an accent stored as a separate character on its letter', () => {
    expect(printed('José Żółć'.normalize('NFD'))).toContain('José Żółć');
  });

  it('keeps line breaks and tabs, and drops characters with no shape', () => {
    const pdf = buildPDF(planWithNote('One\r\nTwo\tthree‍‎️'));
    expect(pdfText(pdf)).toContain('One\nTwo    three');
    expect(pdf.unprintable.characters).toEqual([]);
  });

  it('puts a box in place of a character it cannot print, and reports it once', () => {
    const pdf = buildPDF(planWithNote('李雷 😀 李'));
    expect(pdfText(pdf)).toContain('• □□ □ □');
    expect(pdf.unprintable.characters).toEqual(['李', '雷', '😀']);
    expect(pdf.unprintable.passages).toEqual(['• 李雷 😀 李', '李雷 😀 李']);
  });

  it('does not report text that is left out of the PDF', () => {
    expect(buildPDF(planWithNote('李雷', 'high')).unprintable.characters).toEqual([]);
    expect(buildPDF(planWithNote('李雷', 'high'), { notes: true }).unprintable.characters).toEqual(['李', '雷']);
  });

  it('wraps a long binder title inside the page', () => {
    const title = 'The complete household binder of Wilhelmina and Bartholomew Featherstonehaugh-Cholmondeley, updated yearly';
    const pdf = buildPDF(createEmptyPlan(title, false));
    const lines = pdfText(pdf).split('\n');
    const titleLines = lines.slice(1, lines.findIndex(line => line.startsWith('Generated:')));
    expect(titleLines.length).toBeGreaterThan(1);
    expect(titleLines.map(line => line.trim()).join(' ')).toBe(title);
    pdf.doc.setFontSize(16);
    for (const line of titleLines) expect(pdf.doc.getTextWidth(line)).toBeLessThanOrEqual(170);
  });
});

describe('6: when the PDF font cannot be used', () => {
  const helvetica = (title: string, fonts: Parameters<typeof buildPDFWith>[2] = null) => buildPDFWith(planWithNote(title), {}, fonts);

  it('still makes the PDF, and reports what Helvetica cannot print', () => {
    const pdf = helvetica('José Łuk');
    expect(pdfText(pdf)).toContain('José ?uk');
    expect(pdf.unprintable.characters).toEqual(['Ł']);
  });

  it('does the same when a font file is damaged', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const pdf = helvetica('Plain name', { ...interFonts, bold: new TextEncoder().encode('<!DOCTYPE html>') });
    expect(pdfText(pdf)).toContain('Plain name');
    expect(pdf.doc.output()).not.toContain('Inter');
  });

  it.each([
    ['is missing', () => Promise.resolve(new Response('', { status: 404 }))],
    ['cannot be fetched', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('loads nothing when a file %s', async (_, fetchFont) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(fetchFont));
    await expect(loadPdfFonts()).resolves.toBeNull();
  });
});
