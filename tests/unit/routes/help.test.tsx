import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LanguageProvider } from '~/lib/language-context';
import Help from '~/routes/help';

vi.mock('~/components/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe('Help page modules', () => {
  it('lists modules in the same order as the app nav, with a module per page', () => {
    render(
      <LanguageProvider>
        <Help />
      </LanguageProvider>
    );

    const expectedOrder = [
      'What is ForwardScribe?',
      'Getting Started',
      'Dashboard Module',
      'Searching Your Binder',
      'Contacts Module',
      'Access Instructions Module',
      'Accounts Module',
      'Documents Module',
      'Home Module',
      'Physical Security Module',
      'Security & Recovery Module',
      'Will & Testaments Module',
      'Financial Module',
      'Emergency Info Module',
      'Notes Module',
      'Audit Log Module',
      'Export Module',
      'Older Vault Copies (Rejected Folder)',
      'Security & Privacy',
      'Best Practices',
      'Frequently Asked Questions',
    ];

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(expectedOrder);

    // Expand the new Security & Recovery module and check its actual rendered content.
    fireEvent.click(screen.getByText('Security & Recovery Module'));
    expect(screen.getByText(/security questions and answers/)).toBeInTheDocument();
    expect(screen.getByText('High Sensitivity')).toBeInTheDocument();

    // Expand Home module.
    fireEvent.click(screen.getByText('Home Module'));
    expect(screen.getByText(/ongoing care and maintenance of your home/)).toBeInTheDocument();

    // Expand Audit Log module.
    fireEvent.click(screen.getByText('Audit Log Module'));
    expect(screen.getByText('Not a Security Control')).toBeInTheDocument();
  });

  it('describes the auto-lock timeout and notification order features accurately', () => {
    render(
      <LanguageProvider>
        <Help />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByText('Getting Started'));
    expect(screen.getByText(/default: 10 minutes/)).toBeInTheDocument();
    expect(screen.getByText(/Settings → Preferences → Auto-Lock Timeout/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Contacts Module'));
    expect(screen.getByText(/use the up\/down arrows on each contact card/)).toBeInTheDocument();
    expect(screen.queryByText(/notification tiers in the Access module/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tertiary/)).not.toBeInTheDocument();
  });

  it('says what the PDF leaves out: attached files, and whole high-sensitivity entries', () => {
    render(
      <LanguageProvider>
        <Help />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByText('Documents Module'));
    expect(screen.getByText(/never in the PDF export, which lists only their names/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Export Module'));
    expect(screen.getByText(/Attached files are never in the PDF\./)).toBeInTheDocument();
    expect(screen.getByText(/This applies to the whole entry/)).toBeInTheDocument();
    expect(screen.getByText(/The PDF has no password and isn't encrypted/)).toBeInTheDocument();
    // Once for the PDF, once for the ZIP of attached files.
    expect(screen.getAllByText(/Don't save it in a synced or shared folder/)).toHaveLength(2);
    expect(screen.getByText(/the ZIP has no password and isn't encrypted/)).toBeInTheDocument();
    expect(screen.getByText(/saves every attached file in one ZIP file/)).toBeInTheDocument();
    expect(screen.getByText(/Includes every entry, the attached files themselves/)).toBeInTheDocument();
    expect(screen.queryByText(/with all your information/)).not.toBeInTheDocument();
  });

  it('explains the rejected folder, including passphrases and safe cleanup', () => {
    render(
      <LanguageProvider>
        <Help />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByText('Older Vault Copies (Rejected Folder)'));
    expect(screen.getByText(/that old passphrase can still open it/)).toBeInTheDocument();
    expect(screen.getByText(/Never delete vault\.enc/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Rejected Folder' })).toBeInTheDocument();
  });

  it('explains the decryption failure message in the FAQ', () => {
    render(
      <LanguageProvider>
        <Help />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByText('Frequently Asked Questions'));
    expect(screen.getByText('What does "Incorrect passphrase or corrupted data" mean?')).toBeInTheDocument();
    expect(screen.getByText(/A wrong passphrase is the more common cause/)).toBeInTheDocument();
    expect(screen.getByText(/Your printed PDF/)).toBeInTheDocument();
  });
});
