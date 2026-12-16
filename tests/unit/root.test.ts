import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { links } from '~/root';

// ForwardScribe makes no network calls (CLAUDE.md constraint 4). The app
// once loaded Inter from Google Fonts on every launch; these keep any
// startup resource, including fonts, inside the app.
describe('root resources', () => {
  it('links only to files bundled with the app', () => {
    const hrefs = links().map((link) => ('href' in link ? link.href : undefined));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href).toMatch(/^\/[^/]/);
    }
  });

  it('loads fonts from files bundled with the app', () => {
    const css = readFileSync('app/app.css', 'utf8');
    const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(/^\/fonts\//);
    }
  });
});
