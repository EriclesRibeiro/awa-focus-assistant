import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '@renderer/shared/components/modal';

afterEach(cleanup);

function ModalHarness({ onCancel }: { onCancel?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <Modal
        open={open}
        title="Confirmar ação"
        confirmLabel="Confirmar"
        onCancel={() => {
          onCancel?.();
          setOpen(false);
        }}
        onConfirm={() => undefined}
      >
        <p>Consequências da ação.</p>
      </Modal>
    </div>
  );
}

describe('Modal accessibility', () => {
  it('exposes a modal dialog and traps Tab in both directions', () => {
    render(<ModalHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('awa-dialog-title');

    const cancel = screen.getByRole('button', { name: 'Cancelar' });
    const confirm = screen.getByRole('button', { name: 'Confirmar' });
    expect(document.activeElement).toBe(cancel);

    confirm.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(cancel);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirm);
  });

  it('cancels with Escape and restores focus to the trigger', () => {
    const onCancel = vi.fn();
    render(<ModalHarness onCancel={onCancel} />);
    const trigger = screen.getByRole('button', { name: 'Abrir' });
    trigger.focus();
    fireEvent.click(trigger);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onCancel).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('does not close with Escape while pending', () => {
    const { rerender } = render(
      <Modal
        open
        title="Confirmar"
        confirmLabel="Confirmar"
        pending
        onCancel={() => undefined}
        onConfirm={() => undefined}
      >
        <p>Processando.</p>
      </Modal>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();

    rerender(
      <Modal
        open
        title="Confirmar"
        confirmLabel="Confirmar"
        pending
        onCancel={() => undefined}
        onConfirm={() => undefined}
      >
        <p>Processando.</p>
      </Modal>,
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
