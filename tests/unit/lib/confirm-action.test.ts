import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { confirm } from '@tauri-apps/plugin-dialog';
import { confirmAction } from '~/lib/confirm-action';

vi.mock('@tauri-apps/plugin-dialog', () => ({ confirm: vi.fn() }));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('confirmAction', () => {
  beforeEach(() => {
    vi.mocked(confirm).mockReset();
  });

  it('shows a native warning dialog and resolves to the answer', async () => {
    vi.mocked(confirm).mockResolvedValue(true);
    await expect(confirmAction('Delete this?')).resolves.toBe(true);
    expect(confirm).toHaveBeenCalledWith('Delete this?', { kind: 'warning' });

    vi.mocked(confirm).mockResolvedValue(false);
    await expect(confirmAction('Delete this?')).resolves.toBe(false);
  });

  it('rejects when the dialog cannot be shown, so nothing proceeds unanswered', async () => {
    vi.mocked(confirm).mockRejectedValue(new Error('dialog unavailable'));
    await expect(confirmAction('Delete this?')).rejects.toThrow('dialog unavailable');
  });
});

// In the real app tauri-plugin-dialog replaces window.confirm with an async function
// that returns a Promise. `!confirm(...)` is then always false, so the code carries on
// without an answer. Tests running in a browser can't see this, because confirm() is
// real there, so guard against it at the source level.
describe('confirmation call sites', () => {
  const files = sourceFiles(join(process.cwd(), 'app'));

  it('never uses the browser confirm()', () => {
    const offenders = files.filter(file =>
      !file.endsWith('confirm-action.ts') && /(^|[^\w.])(window\.)?confirm\(/m.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('always awaits confirmAction', () => {
    const offenders = files.filter(file => {
      if (file.endsWith('confirm-action.ts')) return false;
      const source = readFileSync(file, 'utf8');
      return (source.match(/confirmAction\(/g) ?? []).length !== (source.match(/await confirmAction\(/g) ?? []).length;
    });
    expect(offenders).toEqual([]);
  });
});
