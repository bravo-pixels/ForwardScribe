import type jsPDF from 'jspdf';

// jsPDF (uncompressed, standard fonts) writes each rendered line as a `(text) Tj`
// operator in the raw output. Pull those back out so tests can assert on what a
// reader of the printed PDF would actually see.
export function pdfText(doc: jsPDF): string {
  const raw = doc.output();
  const lines: string[] = [];
  const re = /\(((?:\\.|[^\\)])*)\) Tj/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    lines.push(match[1].replace(/\\([()\\])/g, '$1'));
  }
  return lines.join('\n');
}
