import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// The native window's Content Security Policy. Tauri adds hashes for the inline scripts in
// index.html and its own startup scripts when it builds the app.
const csp: string = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).app.security.csp;
const directives = new Map(
  csp.split(';').map((part) => {
    const [name, ...sources] = part.trim().split(/\s+/);
    return [name, sources] as const;
  })
);

describe('content security policy', () => {
  it('is set', () => {
    expect(typeof csp).toBe('string');
    expect(directives.get('default-src')).toEqual(["'self'"]);
  });

  it('allows no inline or evaluated code', () => {
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
    expect(directives.get('script-src')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
  });

  it('reaches no remote host, only the app, its native side and data: URLs', () => {
    const remote = csp.match(/https?:\/\/[^\s;]+/g) ?? [];
    expect(remote).toEqual(['http://ipc.localhost']);
    // Decoding base64 goes through fetch() on a data: URL (app/lib/crypto.ts).
    expect(directives.get('connect-src')).toContain('data:');
  });
});
