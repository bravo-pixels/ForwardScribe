import { confirm } from '@tauri-apps/plugin-dialog';

// Asks for a yes or no in a native dialog. Always use this, and always await it, rather
// than the browser's confirm(): in the real app tauri-plugin-dialog replaces
// window.confirm with an async function, so `!confirm(...)` sees a Promise, which is
// truthy, and carries on without an answer. tests/unit/lib/confirm-action.test.ts
// guards this, because the browser-based tests have a real confirm() and can't see it.
export function confirmAction(message: string): Promise<boolean> {
  return confirm(message, { kind: 'warning' });
}
