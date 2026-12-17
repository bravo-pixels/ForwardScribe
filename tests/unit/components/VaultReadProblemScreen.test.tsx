import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { VaultReadProblemScreen } from '~/components/VaultReadProblemScreen';
import type { VaultReadProblem } from '~/lib/vault-storage';
import en from '~/lib/i18n/locales/en.json';

const lookUp = (key: string) =>
  key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown>)?.[part], en);

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: lookUp }),
}));

function renderScreen(problem: VaultReadProblem, onRetry = vi.fn().mockResolvedValue(undefined)) {
  const onChooseFolder = vi.fn();
  render(
    <VaultReadProblemScreen problem={problem} vaultDir="/Volumes/USB/Binder" onRetry={onRetry} onChooseFolder={onChooseFolder} />
  );
  return { onRetry, onChooseFolder };
}

describe('VaultReadProblemScreen', () => {
  it.each([
    ['folder-missing', /folder isn't there/i],
    ['not-downloaded', /may not be downloaded/i],
    ['no-permission', /Privacy & Security/],
    ['slow', /longer than usual/i],
    ['other', /Something went wrong/i],
  ] as const)('explains %s, with the folder and the error itself', (reason, text) => {
    renderScreen({ reason, message: 'os error 60' });

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByText('/Volumes/USB/Binder')).toBeInTheDocument();
    expect(screen.getByText(/os error 60/)).toBeInTheDocument();
  });

  it('can be retried again and again', async () => {
    const { onRetry } = renderScreen({ reason: 'other', message: 'x' });

    fireEvent.click(screen.getByText('Try Again'));
    expect(screen.getByText('Checking…')).toBeDisabled();
    await waitFor(() => expect(screen.getByText('Try Again')).toBeEnabled());
    fireEvent.click(screen.getByText('Try Again'));
    await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(2));
  });

  it('offers a different folder, and never a new binder', () => {
    const { onChooseFolder } = renderScreen({ reason: 'folder-missing', message: 'x' });

    fireEvent.click(screen.getByText('Choose a Different Folder'));
    expect(onChooseFolder).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Create Binder')).not.toBeInTheDocument();
  });
});
