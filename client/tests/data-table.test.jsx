import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import DataTable from '@/components/ui/DataTable.jsx';

function setup() {
  const onRowClick = vi.fn();
  const onDownload = vi.fn();
  const columns = [
    { key: 'name', header: 'Name' },
    {
      key: 'actions',
      header: 'Actions',
      render: () => (
        <span onClick={(event) => event.stopPropagation()}>
          <button type="button" onClick={onDownload}>
            Download
          </button>
        </span>
      ),
    },
  ];
  render(<DataTable columns={columns} data={[{ id: 1, name: 'November' }]} onRowClick={onRowClick} />);
  const button = within(screen.getByRole('table')).getByRole('button', { name: 'Download' });
  return { onRowClick, onDownload, button, row: button.closest('tr') };
}

it.each(['{Enter}', ' '])('pressing %j on a button inside a clickable row runs the button, not the row', async (key) => {
  const { onRowClick, onDownload, button } = setup();
  button.focus();
  await userEvent.keyboard(key);
  expect(onDownload).toHaveBeenCalledTimes(1);
  expect(onRowClick).not.toHaveBeenCalled();
});

it.each(['{Enter}', ' '])('pressing %j on the row itself opens it', async (key) => {
  const { onRowClick, row } = setup();
  row.focus();
  await userEvent.keyboard(key);
  expect(onRowClick).toHaveBeenCalledWith({ id: 1, name: 'November' });
});
