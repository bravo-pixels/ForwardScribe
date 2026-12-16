import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DecryptFailureHelp } from '~/components/DecryptFailureHelp';
import { decryptPlanRaw, PBKDF2_ITERATIONS_LEGACY } from '~/lib/crypto';

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

async function realDecryptFailureMessage(): Promise<string> {
  try {
    await decryptPlanRaw(
      { encrypted: new Uint8Array(32), iv: new Uint8Array(12), salt: new Uint8Array(16), iterations: PBKDF2_ITERATIONS_LEGACY },
      'wrong passphrase'
    );
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('expected decryption to fail');
}

describe('DecryptFailureHelp', () => {
  it('appears for the message decryption really throws', async () => {
    render(<DecryptFailureHelp message={await realDecryptFailureMessage()} />);
    expect(screen.getByText('help.sections.faq.decryptFailureSummary')).toBeInTheDocument();
    expect(screen.getByText('help.sections.faq.decryptFailureRepairTitle')).toBeInTheDocument();
  });

  it('stays hidden for any other error', () => {
    const { container } = render(<DecryptFailureHelp message="Passphrases do not match" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('stays hidden when there is no error', () => {
    const { container } = render(<DecryptFailureHelp message={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
