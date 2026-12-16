import { invoke } from '@tauri-apps/api/core';

export const APP_VERSION = __APP_VERSION__;

export const SOURCE_ADDRESS = 'github.com/bravo-pixels/ForwardScribe';

// Shown as text as well, so it can be typed into a browser if the button can't open it.
export const RELEASES_ADDRESS = 'github.com/bravo-pixels/ForwardScribe/releases';

// Opens the Releases page in the default browser (src-tauri/src/about.rs). The app itself
// never contacts it: there's no automatic check, download or install.
export async function openReleasesPage(): Promise<void> {
  await invoke('open_releases_page');
}
