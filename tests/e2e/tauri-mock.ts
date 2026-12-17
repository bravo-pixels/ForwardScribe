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

// Makes reading the vault fail the way vault.rs reports it, or work again with null.
export async function setVaultReadError(page: Page, error: { reason: string; message: string } | null): Promise<void> {
  await page.evaluate(value => {
    const state = JSON.parse(localStorage.getItem('__tauri_mock_state__') ?? '{}');
    state.vaultReadError = value;
    localStorage.setItem('__tauri_mock_state__', JSON.stringify(state));
  }, error);
}

// Makes writing the vault fail with this message, or work again with null.
export async function setVaultWriteError(page: Page, message: string | null): Promise<void> {
  await page.evaluate(value => {
    const state = JSON.parse(localStorage.getItem('__tauri_mock_state__') ?? '{}');
    state.vaultWriteError = value;
    localStorage.setItem('__tauri_mock_state__', JSON.stringify(state));
  }, message);
}

// Leaves a copy of the vault as it is now next to it, like a sync tool does.
// The app notices when the window is next focused.
export async function addConflictCopy(page: Page, filename: string): Promise<void> {
  await page.evaluate(name => {
    const state = JSON.parse(localStorage.getItem('__tauri_mock_state__') ?? '{}');
    state.conflicts = { ...state.conflicts, [name]: state.vaultBytesBase64 };
    localStorage.setItem('__tauri_mock_state__', JSON.stringify(state));
  }, filename);
}

// Puts other contents in vault.enc, as a sync tool does, and returns what was there.
export async function replaceVault(page: Page, change: (bytes: Buffer) => Buffer): Promise<Buffer> {
  const before = Buffer.from((await readMockState(page)).vaultBytesBase64, 'base64');
  await page.evaluate(value => {
    const state = JSON.parse(localStorage.getItem('__tauri_mock_state__') ?? '{}');
    state.vaultBytesBase64 = value;
    localStorage.setItem('__tauri_mock_state__', JSON.stringify(state));
  }, change(Buffer.from(before)).toString('base64'));
  return before;
}

export async function focusWindow(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __mockEmit__: (event: string) => void }).__mockEmit__('tauri://focus'));
}

// Asks the window to close, as the red button does. Tauri leaves the rest to the app.
export async function requestClose(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __mockEmit__: (event: string) => void }).__mockEmit__('tauri://close-requested'));
}

// Whether the app has let the window close.
export async function windowIsClosed(page: Page): Promise<boolean> {
  return (await readMockState(page)).windowDestroyed === true;
}

// Whether the vault on the mocked disk is stored encrypted (byte 1 of vault.enc).
export async function vaultIsEncryptedOnDisk(page: Page): Promise<boolean> {
  return Buffer.from((await readMockState(page)).vaultBytesBase64, 'base64')[1] === 1;
}

export async function installTauriMock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const STORAGE_KEY = '__tauri_mock_state__';

    interface MockState {
      vaultDir: string | null;
      vaultBytesBase64: string;
      providerName: string | null;
      providerTipShown: boolean;
      savedFiles: MockSavedFile[];
      dialogAnswer: 'Ok' | 'Cancel';
      dialogMessages: string[];
      archivedVaultCount: number;
      vaultReadError?: { reason: string; message: string } | null;
      vaultWriteError?: string | null;
      conflicts?: Record<string, string>;
      windowDestroyed?: boolean;
      vaultEncrypted?: boolean;
    }

    interface MockSavedFile {
      suggestedName: string | null;
      base64: string;
    }

    function defaultState(): MockState {
      return {
        vaultDir: null,
        vaultBytesBase64: '',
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

    // The same check vault.rs makes just before it replaces the vault.
    async function checkExpectedVault(options?: { headers?: Record<string, string> }): Promise<void> {
      const disk = base64ToBytes(loadState().vaultBytesBase64);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', disk as BufferSource));
      const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (options?.headers?.['expected-vault'] !== (disk.length ? hash : 'none')) {
        throw { reason: 'changed', message: 'The vault was changed on another device since it was opened' };
      }
    }

    const callbacks: ((event: unknown) => void)[] = [];
    const listeners: { event: string; callback: (event: unknown) => void }[] = [];
    (window as unknown as { __mockEmit__: unknown }).__mockEmit__ = (event: string) =>
      listeners.filter((listener) => listener.event === event).forEach((listener) => listener.callback({ event, payload: null }));

    async function mockInvoke(cmd: string, args?: any, options?: any): Promise<unknown> {
      if (cmd === 'write_vault') await checkExpectedVault(options);
      if (cmd === 'clear_vault') await checkExpectedVault({ headers: { 'expected-vault': args.expected } });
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
        case 'get_vault_encrypted':
          return state.vaultEncrypted ?? null;
        case 'set_vault_encrypted':
          state.vaultEncrypted = args.encrypted;
          saveState(state);
          return null;
        case 'get_provider_tip_shown':
          return state.providerTipShown;
        case 'set_provider_tip_shown':
          state.providerTipShown = !!args.shown;
          saveState(state);
          return null;
        case 'read_vault':
          if (state.vaultReadError) throw state.vaultReadError;
          return base64ToBytes(state.vaultBytesBase64).buffer;
        case 'create_vault':
        case 'write_vault': {
          if (cmd === 'create_vault' && state.vaultBytesBase64) {
            throw 'There is already a binder in this folder';
          }
          if (state.vaultWriteError) throw { reason: 'other', message: state.vaultWriteError };
          const bytes = extractWriteBytes(args);
          state.vaultBytesBase64 = bytesToBase64(bytes);
          saveState(state);
          return null;
        }
        case 'clear_vault':
          state.vaultBytesBase64 = '';
          state.archivedVaultCount += 1;
          saveState(state);
          return null;
        case 'list_conflicts':
          return Object.entries(state.conflicts ?? {}).map(([filename, bytes]) => ({ filename, mtime: 1753236359, size: bytes.length }));
        case 'resolve_conflict':
          if (args.keep !== 'vault.enc') state.vaultBytesBase64 = state.conflicts![args.keep];
          state.conflicts = {};
          saveState(state);
          return null;
        case 'plugin:event|listen':
          listeners.push({ event: args.event, callback: callbacks[args.handler] });
          return listeners.length - 1;
        case 'plugin:event|unlisten':
          delete listeners[args.eventId];
          return null;
        case 'plugin:window|destroy':
          state.windowDestroyed = true;
          saveState(state);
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

    (window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: unknown }).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: (cmd: string, args?: unknown, options?: unknown) => mockInvoke(cmd, args, options),
      transformCallback: (callback: (event: unknown) => void) => callbacks.push(callback) - 1,
      metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
      unregisterCallback: () => {},
      convertFileSrc: (path: string) => path,
    };
  });
}
