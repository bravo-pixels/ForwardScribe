import { readFileSync } from 'node:fs';
import type { HighSensitivityInclusions } from '~/lib/pdf-generator';
import { buildPDF as buildPDFWith } from '~/lib/pdf-generator';
import type { PdfFonts } from '~/lib/pdf-fonts';
import type { Plan } from '~/types';
import { pdfText as readPdfText } from '../../pdf-text';

export const interFonts: PdfFonts = {
  regular: new Uint8Array(readFileSync('public/fonts/Inter-Regular.ttf')),
  bold: new Uint8Array(readFileSync('public/fonts/Inter-Bold.ttf')),
};

// Builds the PDF with the fonts the app uses.
export const buildPDF = (plan: Plan, inclusions: HighSensitivityInclusions = {}) => buildPDFWith(plan, inclusions, interFonts);

export const pdfText = ({ doc }: ReturnType<typeof buildPDFWith>) => readPdfText(doc.output());
