import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { Modal } from '~/components/Modal';

// That Escape works at all in the real app is tested in tests/e2e/vault_safety.spec.ts: jsdom
// can't reproduce a render landing between two key listeners.
const pressEscape = () => fireEvent.keyDown(document.body, { key: 'Escape' });

describe('Modal', () => {
  it('closes only the modal opened last, and the one below it next', () => {
    const closeForm = vi.fn();
    const closeWarning = vi.fn();
    const modals = (isWarningOpen: boolean) => (
      <>
        <Modal isOpen={isWarningOpen} onClose={closeWarning} title="Warning">text</Modal>
        <Modal isOpen onClose={closeForm} title="Form">fields</Modal>
      </>
    );
    const { rerender } = render(modals(false));
    rerender(modals(true));
    pressEscape();
    expect([closeWarning.mock.calls.length, closeForm.mock.calls.length]).toEqual([1, 0]);

    rerender(modals(false));
    pressEscape();
    expect(closeForm).toHaveBeenCalledOnce();
  });

  it('ignores Escape while closed', () => {
    const onClose = vi.fn();
    render(<Modal isOpen={false} onClose={onClose} title="Form">fields</Modal>);
    pressEscape();
    expect(onClose).not.toHaveBeenCalled();
  });
});
