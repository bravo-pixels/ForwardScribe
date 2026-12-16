import { useState } from 'react';

// Shared busy/error bookkeeping for one-off async actions (folder pickers, confirm
// steps, etc.) so call sites don't each hand-roll the same try/busy/catch/finally shape.
export function useAsyncAction(fallbackErrorMessage: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: () => Promise<void>): Promise<void> => {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallbackErrorMessage);
    } finally {
      setBusy(false);
    }
  };

  return { busy, error, setError, run };
}
