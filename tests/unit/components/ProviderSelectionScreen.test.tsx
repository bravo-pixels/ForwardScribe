import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProviderSelectionScreen } from '~/components/ProviderSelectionScreen';

const mockDetectProviders = vi.fn();

vi.mock('~/lib/vault-storage', () => ({
  detectProviders: () => mockDetectProviders(),
}));

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

describe('ProviderSelectionScreen', () => {
  const onSelectProvider = vi.fn();
  const onSelectCustom = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows a loading state until detection resolves', async () => {
    let resolve: (value: unknown[]) => void = () => {};
    mockDetectProviders.mockReturnValue(new Promise((r) => { resolve = r; }));

    render(<ProviderSelectionScreen onSelectProvider={onSelectProvider} onSelectCustom={onSelectCustom} />);

    expect(screen.getByText('providerSelection.loading')).toBeInTheDocument();

    resolve([]);
    await waitFor(() => expect(screen.queryByText('providerSelection.loading')).not.toBeInTheDocument());
  });

  it('marks detected providers selectable and undetected providers disabled', async () => {
    mockDetectProviders.mockResolvedValue([
      { name: 'iCloud Drive', path: '/Users/x/Library/Mobile Documents/com~apple~CloudDocs', note: null },
    ]);

    render(<ProviderSelectionScreen onSelectProvider={onSelectProvider} onSelectCustom={onSelectCustom} />);

    await waitFor(() => expect(screen.getByText('iCloud Drive')).toBeInTheDocument());

    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    // iCloud Drive, Dropbox, Google Drive, OneDrive, Somewhere else
    expect(radios).toHaveLength(5);
    expect(radios[0].disabled).toBe(false); // iCloud Drive - detected
    expect(radios[1].disabled).toBe(true); // Dropbox - not detected
    expect(radios[2].disabled).toBe(true); // Google Drive - not detected
    expect(radios[3].disabled).toBe(true); // OneDrive - not detected
    expect(radios[4].disabled).toBe(false); // Somewhere else - always available
  });

  it('disables Continue until a provider is selected, then calls onSelectProvider', async () => {
    const provider = { name: 'iCloud Drive', path: '/Users/x/iCloud', note: null };
    mockDetectProviders.mockResolvedValue([provider]);

    render(<ProviderSelectionScreen onSelectProvider={onSelectProvider} onSelectCustom={onSelectCustom} />);

    await waitFor(() => expect(screen.getByText('iCloud Drive')).toBeInTheDocument());

    const continueButton = screen.getByText('providerSelection.continueButton');
    expect(continueButton).toBeDisabled();

    fireEvent.click(screen.getByText('iCloud Drive'));
    expect(continueButton).not.toBeDisabled();

    fireEvent.click(continueButton);
    expect(onSelectProvider).toHaveBeenCalledWith(provider);
    expect(onSelectCustom).not.toHaveBeenCalled();
  });

  it('calls onSelectCustom when "Somewhere else" is chosen', async () => {
    mockDetectProviders.mockResolvedValue([]);

    render(<ProviderSelectionScreen onSelectProvider={onSelectProvider} onSelectCustom={onSelectCustom} />);

    await waitFor(() => expect(screen.getByText('providerSelection.somewhereElse')).toBeInTheDocument());

    fireEvent.click(screen.getByText('providerSelection.somewhereElse'));
    fireEvent.click(screen.getByText('providerSelection.continueButton'));

    expect(onSelectCustom).toHaveBeenCalledTimes(1);
    expect(onSelectProvider).not.toHaveBeenCalled();
  });

  it('falls back to an empty provider list and shows an error if detection fails', async () => {
    mockDetectProviders.mockRejectedValue(new Error('boom'));

    render(<ProviderSelectionScreen onSelectProvider={onSelectProvider} onSelectCustom={onSelectCustom} />);

    await waitFor(() => expect(screen.getByText('providerSelection.errorGeneric')).toBeInTheDocument());
    expect(screen.getByText('providerSelection.somewhereElse')).toBeInTheDocument();

    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios.every((r, i) => (i === radios.length - 1 ? !r.disabled : r.disabled))).toBe(true);
  });
});
