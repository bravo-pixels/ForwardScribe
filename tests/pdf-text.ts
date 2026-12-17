// Reads back the text of an uncompressed jsPDF document, one rendered line per line, so tests
// can assert on what a reader of the printed PDF would see. `raw` has one character per byte.
//
// A built-in font's text is written as `(text) Tj`. An embedded font's is `<glyph ids> Tj`, and
// the font's ToUnicode table says which character each glyph stands for.
export function pdfText(raw: string): string {
  const object = (id: string) => new RegExp(`(?:^|\\n)${id} 0 obj([\\s\\S]*?)endobj`).exec(raw)?.[1] ?? '';

  const characters = new Map<string, Map<string, string>>();
  for (const [, name, id] of raw.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const table = /\/ToUnicode (\d+) 0 R/.exec(object(id));
    if (!table) continue;
    characters.set(name, new Map(
      [...object(table[1]).matchAll(/<([0-9a-f]{4})><([0-9a-f]{4})>/gi)]
        .map(([, glyph, code]) => [glyph.toLowerCase(), String.fromCharCode(parseInt(code, 16))])));
  }

  const lines: string[] = [];
  let font: Map<string, string> | undefined;
  for (const [, name, plain, glyphs] of raw.matchAll(/\/(F\d+) [\d.]+ Tf|\(((?:\\.|[^\\)])*)\) Tj|<([0-9a-f]*)> Tj/gi)) {
    if (name) {
      font = characters.get(name);
    } else if (plain !== undefined) {
      lines.push(plain.replace(/\\([()\\])/g, '$1'));
    } else {
      // A glyph without a character would be lost to a reader who copies or searches the text.
      lines.push((glyphs.match(/.{4}/g) ?? []).map(glyph => font?.get(glyph.toLowerCase()) ?? '�').join(''));
    }
  }
  return lines.join('\n');
}
