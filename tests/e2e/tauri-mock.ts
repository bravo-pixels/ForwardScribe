import type { Page } from '@playwright/test';

// The app is built entirely around Tauri's IPC bridge (window.__TAURI_INTERNALS__),
// which doesn't exist when Playwright drives the plain Vite dev server in a normal
// Chromium tab. Every invoke() call — our custom commands (get_vault_dir, read_vault,
// write_vault, ...) and every Tauri plugin command (plugin:dialog|open,
// plugin:dialog|save, plugin:fs|write_file, ...) — routes through this single
// function, so one mock implementing it covers the whole app.
//
// State is persisted in localStorage (not a JS closure) specifically so it survives
// page.goto() reloads within a single test — addInitScript's injected function runs
// fresh on every navigation, but localStorage is origin-scoped and outlives that.
// Each Playwright test gets its own browser context, so state still starts fresh
// per test.
// Every file the app has written through the mocked Save As dialog, oldest first.
export async function savedFiles(page: Page): Promise<{ suggestedName: string | null; bytes: Buffer }[]> {
  const files = await page.evaluate(() => {
    const raw = localStorage.getItem('__tauri_mock_state__');
    return (raw ? JSON.parse(raw).savedFiles : []) as { suggestedName: string | null; base64: string }[];
  });
  return files.map(file => ({ suggestedName: file.suggestedName, bytes: Buffer.from(file.base64, 'base64') }));
}

function readMockState(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('__tauri_mock_state__') ?? '{}'));
}

// Sets how the mocked native dialog answers from now on.
export async function setDialogAnswer(page: Page, answer: 'Ok' | 'Cancel'): Promise<void> {
  await page.evaluate(value => {
    const state = JSON.parse(localStorage.getItem('__tauri_mock_state__') ?? '{}');
    state.dialogAnswer = value;
    localStorage.setItem('__tauri_mock_state__', JSON.stringify(state));
  }, answer);
}

// Every message the app has shown through the mocked native dialog, oldest first.
export async function dialogMessages(page: Page): Promise<string[]> {
  return (await readMockState(page)).dialogMessages ?? [];
}

export async function archivedVaultCount(page: Page): Promise<number> {
  return (await readMockState(page)).archivedVaultCount ?? 0;
}

export async function installTauriMock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const STORAGE_KEY = '__tauri_mock_state__';

    interface MockState {
      vaultDir: string | null;
      vaultBytesBase64: string;
      vaultWritten: boolean;
      vaultMtime: number;
      providerName: string | null;
      providerTipShown: boolean;
      savedFiles: MockSavedFile[];
      dialogAnswer: 'Ok' | 'Cancel';
      dialogMessages: string[];
      archivedVaultCount: number;
    }

    interface MockSavedFile {
      suggestedName: string | null;
      base64: string;
    }

    function defaultState(): MockState {
      return {
        vaultDir: null,
        vaultBytesBase64: '',
        vaultWritten: false,
        vaultMtime: 0,
        providerName: null,
        providerTipShown: false,
        savedFiles: [],
        dialogAnswer: 'Ok',
        dialogMessages: [],
        archivedVaultCount: 0,
      };
    }

    function loadState(): MockState {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : defaultState();
      } catch {
        return defaultState();
      }
    }

    function saveState(state: MockState): void {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }

    function bytesToBase64(bytes: Uint8Array): string {
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    }

    function base64ToBytes(base64: string): Uint8Array {
      if (!base64) return new Uint8Array(0);
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }

    // Remembers the name offered by the last Save As, for the write that follows it.
    let lastSuggestedName: string | null = null;

    function extractWriteBytes(args: unknown): Uint8Array {
      if (args instanceof Uint8Array) return args;
      if (args instanceof ArrayBuffer) return new Uint8Array(args);
      if (args && typeof args === 'object' && Array.isArray((args as { bytes?: unknown }).bytes)) {
        return new Uint8Array((args as { bytes: number[] }).bytes);
      }
      return new Uint8Array(0);
    }

    async function mockInvoke(cmd: string, args?: any): Promise<unknown> {
      const state = loadState();

      switch (cmd) {
        case 'get_vault_dir':
          return state.vaultDir;
        case 'set_vault_dir':
          state.vaultDir = args.path;
          saveState(state);
          return null;
        case 'detect_providers':
          return [];
        case 'create_provider_subdir':
          return `${args.providerPath}/ForwardScribe`;
        case 'get_provider_name':
          return state.providerName;
        case 'set_provider_name':
          state.providerName = args.providerName ?? null;
          saveState(state);
          return null;
        case 'get_provider_tip_shown':
          return state.providerTipShown;
        case 'set_provider_tip_shown':
          state.providerTipShown = !!args.shown;
          saveState(state);
          return null;
        case 'read_vault':
          return base64ToBytes(state.vaultBytesBase64).buffer;
        case 'write_vault': {
          const bytes = extractWriteBytes(args);
          state.vaultBytesBase64 = bytesToBase64(bytes);
          state.vaultWritten = true;
          state.vaultMtime += 1;
          saveState(state);
          return null;
        }
        case 'vault_mtime':
          return state.vaultWritten ? state.vaultMtime : null;
        case 'list_conflicts':
          return [];
        case 'resolve_conflict':
          return null;
        case 'open_rejected_folder':
          return null;
        case 'archive_vault':
          state.archivedVaultCount += 1;
          saveState(state);
          return null;
        case 'plugin:dialog|message':
          state.dialogMessages.push(args.message);
          saveState(state);
          return state.dialogAnswer;
        case 'plugin:dialog|open':
          // Simulates the user picking a folder in the native "Somewhere else" flow.
          return '/mock/e2e-vault-dir';
        case 'plugin:dialog|save':
          // Simulates the user accepting the suggested name in the Save As dialog.
          lastSuggestedName = args?.options?.defaultPath ?? null;
          return `/mock/saved/${lastSuggestedName}`;
        case 'plugin:fs|write_file':
          state.savedFiles.push({ suggestedName: lastSuggestedName, base64: bytesToBase64(extractWriteBytes(args)) });
          saveState(state);
          return null;
        default:
          console.warn('[tauri-mock] unhandled invoke command:', cmd, args);
          return null;
      }
    }

    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: (cmd: string, args?: unknown) => mockInvoke(cmd, args),
      transformCallback: () => 0,
      unregisterCallback: () => {},
      convertFileSrc: (path: string) => path,
    };
  });
}
