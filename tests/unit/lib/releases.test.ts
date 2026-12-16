import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { invoke } from '@tauri-apps/api/core';
import { APP_VERSION, openReleasesPage } from '~/lib/releases';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

describe('releases', () => {
  it('shows the version the release build stamps into the app', () => {
    const tauriConfig = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
    expect(APP_VERSION).toBe(tauriConfig.version);
  });

  it('asks the native side to open the fixed releases page, passing no address', async () => {
    await openReleasesPage();
    expect(invoke).toHaveBeenCalledWith('open_releases_page');
  });
});

describe('public addresses', () => {
  it('point the app and the native command at the same repository', async () => {
    const { RELEASES_ADDRESS, SOURCE_ADDRESS } = await import('~/lib/releases');
    const native = readFileSync('src-tauri/src/about.rs', 'utf8');
    expect(RELEASES_ADDRESS).toBe(`${SOURCE_ADDRESS}/releases`);
    expect(native).toContain(`"https://${RELEASES_ADDRESS}"`);
  });
});
