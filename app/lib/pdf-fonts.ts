import jsPDF from 'jspdf';

// The PDF is the fallback for when nothing else works, so it must come out whatever happens
// to the font: Inter is used if it loads, and jsPDF's built-in Helvetica if it doesn't.
// Inter covers Latin, Greek and Cyrillic. Helvetica covers Western European text only.
export interface PdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}

export interface PdfFont {
  family: string;
  // Printed in place of a character the font doesn't have. jsPDF would leave it out without
  // a trace, or print a different one.
  placeholder: string;
  supports: (char: string) => boolean;
}

// The two files come from the official Inter 4.1 release, like the app's own font.
const FONT_FILES = { regular: '/fonts/Inter-Regular.ttf', bold: '/fonts/Inter-Bold.ttf' };
const FAMILY = 'Inter';

// What jsPDF's standard fonts print correctly (Windows-1252).
const WINDOWS_1252 = /^[ -~\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]$/;

const HELVETICA: PdfFont = {
  family: 'helvetica',
  placeholder: '?',
  supports: (char) => WINDOWS_1252.test(char),
};

async function loadFont(path: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

// Reads the fonts bundled with the app. Null if that fails, which only means Helvetica.
export async function loadPdfFonts(): Promise<PdfFonts | null> {
  try {
    const [regular, bold] = await Promise.all([loadFont(FONT_FILES.regular), loadFont(FONT_FILES.bold)]);
    return { regular, bold };
  } catch (err) {
    console.error('Failed to load the PDF font, using Helvetica:', err);
    return null;
  }
}

// jsPDF takes font files as a string with one character per byte.
function toBinaryString(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return binary;
}

function addFont(doc: jsPDF, style: 'normal' | 'bold', bytes: Uint8Array): (char: string) => boolean {
  const filename = `${FAMILY}-${style}.ttf`;
  doc.addFileToVFS(filename, toBinaryString(bytes));
  doc.addFont(filename, FAMILY, style);
  doc.setFont(FAMILY, style);
  // jsPDF reads the font's character table as 16-bit codes, so nothing above those (emoji,
  // for one) can be printed.
  const { metadata } = doc.getFont() as unknown as { metadata: { characterToGlyph: (code: number) => number } };
  const supports = (char: string) => char.length === 1 && metadata.characterToGlyph(char.charCodeAt(0)) > 0;
  // jsPDF only logs an error for a font it can't read.
  if (!supports('A')) throw new Error(`${filename} can't be read`);
  return supports;
}

export function createDocument(fonts: PdfFonts | null): { doc: jsPDF; font: PdfFont } {
  if (fonts) {
    try {
      const doc = new jsPDF();
      const inBold = addFont(doc, 'bold', fonts.bold);
      const inRegular = addFont(doc, 'normal', fonts.regular);
      return { doc, font: { family: FAMILY, placeholder: '□', supports: (char) => inRegular(char) && inBold(char) } };
    } catch (err) {
      console.error('Failed to use the PDF font, using Helvetica:', err);
    }
  }
  return { doc: new jsPDF(), font: HELVETICA };
}

// Turns text into what `font` can print, reporting each character it has to replace.
export function toPrintable(text: string, font: PdfFont, onUnprintable: (char: string) => void): string {
  const prepared = text
    // One character per accented letter: macOS can store "é" as "e" plus an accent.
    .normalize('NFC')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/\t/g, '    ')
    // Characters with no shape of their own, such as joiners and text direction marks.
    .replace(/(?!\n)[\p{Cc}\p{Cf}\ufe00-\ufe0f]/gu, '');
  return Array.from(prepared, (char) => {
    if (char === '\n' || font.supports(char)) return char;
    onUnprintable(char);
    return font.placeholder;
  }).join('');
}
