import { useEffect, useRef } from 'react';
import { useSession } from '~/lib/session-context';
import { useLanguage } from '~/lib/language-context';
import { confirmAction } from '~/lib/confirm-action';

// Non-visual: holds the window open until everything is saved, and asks first if closing
// would lose edits that can't be. Cmd+Q comes through here too (see menu.rs). Tauri destroys
// the window when the handler returns, unless it prevented that, which is what needs
// core:window:allow-destroy in capabilities/default.json.
export function CloseGuard() {
  const { prepareToClose } = useSession();
  const { t } = useLanguage();

  const canClose = () =>
    prepareToClose(async (reason) => await confirmAction(t('unsavedChanges.closeConfirm', { reason })));
  const canCloseRef = useRef(canClose);
  canCloseRef.current = canClose;

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;

    let unlisten: (() => void) | undefined;
    let cancelled = false;
    let isClosing = false;

    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        if (cancelled) return;
        return getCurrentWindow().onCloseRequested(async (event) => {
          // Asked again while still saving, or while the question is on screen.
          if (isClosing) {
            event.preventDefault();
            return;
          }
          isClosing = true;
          try {
            if (!(await canCloseRef.current())) event.preventDefault();
          } catch (err) {
            console.error('Failed to prepare for closing:', err);
            event.preventDefault();
          } finally {
            isClosing = false;
          }
        });
      })
      .then((fn) => {
        if (cancelled) {
          fn?.();
        } else {
          unlisten = fn;
        }
      })
      .catch((err) => {
        console.error('Failed to register the close handler:', err);
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  return null;
}
