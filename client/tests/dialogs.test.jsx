import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import Modal from '@/components/ui/Modal.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';

/** A button that opens the dialog returned by `children(open, close)`. */
function Opener({ children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {children(open, () => setOpen(false))}
    </>
  );
}

async function openDialog(children) {
  const user = userEvent.setup();
  render(<Opener>{children}</Opener>);
  await user.click(screen.getByRole('button', { name: 'Open' }));
  return user;
}

describe('Dialog focus', () => {
  it('a reason typed straight after opening goes into the text box, spaces included', async () => {
    const onSubmit = vi.fn().mockResolvedValue();
    const user = await openDialog((open, close) => <ReasonDialog open={open} onClose={close} onSubmit={onSubmit} title="Reject?" confirmLabel="Reject" />);
    await user.keyboard('Not a hostel problem');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('textbox').value).toBe('Not a hostel problem');
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(onSubmit).toHaveBeenCalledWith('Not a hostel problem');
  });

  it('starts on the first field when none has autoFocus', async () => {
    await openDialog((open, close) => (
      <Modal open={open} onClose={close} title="Edit">
        <input aria-label="Name" />
        <input aria-label="Code" />
      </Modal>
    ));
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
  });

  it('confirmations still start on Cancel', async () => {
    await openDialog((open, close) => <ConfirmDialog open={open} onClose={close} onConfirm={() => {}} title="Delete?" confirmLabel="Delete" />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it.each([
    ['with an autofocus field', (open, close) => <ReasonDialog open={open} onClose={close} onSubmit={() => {}} title="Reject?" />],
    ['without fields', (open, close) => <Modal open={open} onClose={close} title="Info" />],
    ['mounted only while open', (open, close) => open && <ReasonDialog open onClose={close} onSubmit={() => {}} title="Reject?" />],
  ])('returns focus to the button that opened it: %s', async (_name, dialog) => {
    const user = await openDialog(dialog);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }));
  });
});
