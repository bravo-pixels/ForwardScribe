import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RejectedFolderHelp } from '~/components/RejectedFolderHelp';

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

const mockOpenRejectedFolder = vi.fn();
vi.mock('~/lib/vault-storage', () => ({
  openRejectedFolder: () => mockOpenRejectedFolder(),
}));

const openButton = () => screen.getByRole('button', { name: 'help.sections.rejectedFolder.openButton' });

describe('RejectedFolderHelp', () => {
  beforeEach(() => {
    mockOpenRejectedFolder.mockReset();
  });

  it('opens the folder from the button', async () => {
    mockOpenRejectedFolder.mockResolvedValue(undefined);
    render(<RejectedFolderHelp />);

    fireEvent.click(openButton());

    await waitFor(() => expect(mockOpenRejectedFolder).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('help.sections.rejectedFolder.openError')).not.toBeInTheDocument();
  });

  it('says so when the folder cannot be opened', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockOpenRejectedFolder.mockRejectedValue('open failed');
    render(<RejectedFolderHelp />);

    fireEvent.click(openButton());

    expect(await screen.findByText('help.sections.rejectedFolder.openError')).toBeInTheDocument();
  });

  it('clears an earlier error once the folder opens', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockOpenRejectedFolder.mockRejectedValueOnce('open failed');
    mockOpenRejectedFolder.mockResolvedValue(undefined);
    render(<RejectedFolderHelp />);

    fireEvent.click(openButton());
    await screen.findByText('help.sections.rejectedFolder.openError');
    fireEvent.click(openButton());

    await waitFor(() => expect(screen.queryByText('help.sections.rejectedFolder.openError')).not.toBeInTheDocument());
  });
});
