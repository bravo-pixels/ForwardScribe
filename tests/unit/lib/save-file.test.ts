import { describe, it, expect, vi, beforeEach } from 'vitest';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { saveFileAs } from '~/lib/save-file';

vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn() }));

describe('saveFileAs', () => {
  const bytes = new Uint8Array([1, 2, 3]);

  beforeEach(() => {
    vi.mocked(save).mockReset();
    vi.mocked(writeFile).mockReset();
  });

  it('opens a save dialog with the suggested name, writes to the chosen path, and reports saved', async () => {
    vi.mocked(save).mockResolvedValue('/Users/test/Desktop/renamed.pdf');

    await expect(saveFileAs('suggested.pdf', bytes)).resolves.toBe(true);

    expect(save).toHaveBeenCalledWith({ defaultPath: 'suggested.pdf' });
    expect(writeFile).toHaveBeenCalledWith('/Users/test/Desktop/renamed.pdf', bytes);
  });

  it('writes nothing and reports not saved when the dialog is canceled', async () => {
    vi.mocked(save).mockResolvedValue(null);

    await expect(saveFileAs('suggested.pdf', bytes)).resolves.toBe(false);

    expect(writeFile).not.toHaveBeenCalled();
  });

  it('lets a write failure reach the caller', async () => {
    vi.mocked(save).mockResolvedValue('/Users/test/Desktop/renamed.pdf');
    vi.mocked(writeFile).mockRejectedValue(new Error('disk full'));

    await expect(saveFileAs('suggested.pdf', bytes)).rejects.toThrow('disk full');
  });
});
