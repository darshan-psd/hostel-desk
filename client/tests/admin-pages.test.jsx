import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PolicySettings from '@/features/admin/components/PolicySettings.jsx';
import AdminComplaintDetailPage from '@/features/admin/pages/AdminComplaintDetailPage.jsx';
import AdminDashboard from '@/features/admin/pages/AdminDashboard.jsx';

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  console: { complaints: { get: vi.fn(), forward: vi.fn(), lookups: vi.fn() }, dashboard: vi.fn() },
  adminDashboard: vi.fn(),
}));
vi.mock('@/hooks/useToast.js', () => ({ useToast: () => mocks.toast }));
vi.mock('@/hooks/useAuth.js', () => ({ useAuth: () => ({ user: { id: 1, role: 'estate_manager', fullName: 'Estate Manager' } }) }));
vi.mock('@/api/console.api.js', () => ({ consoleApi: () => mocks.console }));
vi.mock('@/api/admin.api.js', () => ({ adminApi: { dashboard: mocks.adminDashboard } }));
vi.mock('@/features/admin/hooks/useLookups.js', () => ({
  useLookups: () => ({
    data: {
      staff: [],
      departments: [
        { id: 1, name: 'Electrical', isActive: true, defaultSupervisorId: 7 },
        { id: 2, name: 'Furniture', isActive: true, defaultSupervisorId: null },
      ],
      supervisors: [{ id: 7, fullName: 'P. Senthil', departments: [{ id: 1 }] }],
    },
  }),
}));

const complaint = {
  id: 5,
  ticketId: 'HHD-2026-000005',
  title: 'Fan not working',
  category: { id: 1, name: 'Electrical', icon: 'zap' },
  problem: { id: 1, title: 'Fan not working' },
  priority: 'low',
  status: 'submitted',
  createdAt: '2026-12-01T10:00:00Z',
  reopenCount: 0,
  escalationLevel: 0,
  department: { id: 1, name: 'Electrical' },
  supervisor: { id: 7, fullName: 'P. Senthil' },
  reopens: [],
  location: { hostel: { id: 1, name: 'Nilgiri', code: 'NGH' }, block: { id: 1, name: 'Block A', code: 'A' }, floor: { number: 1 }, roomId: 1, roomNumber: '101' },
  student: { id: 9, fullName: 'Priya', registerNumber: '22CSE1001', department: 'CSE', academicYear: 3 },
  assignment: null,
  assignments: [],
  images: { complaint: [], completion: [], reopen: [] },
  timeline: [],
  remarks: [],
  feedback: null,
  actions: ['forward'],
};

beforeEach(() => vi.clearAllMocks());

describe('Forwarding from the complaint page', () => {
  async function forwardToFurniture(response) {
    mocks.console.complaints.get.mockResolvedValue(complaint);
    mocks.console.complaints.forward.mockResolvedValue(response);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/estate/complaints/5']}>
        <Routes>
          <Route path="/estate/complaints/:id" element={<AdminComplaintDetailPage />} />
          <Route path="/estate/complaints" element={<p>Complaint list</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click((await screen.findAllByRole('button', { name: 'Forward' }))[0]);
    await user.selectOptions(screen.getByLabelText('Department'), 'Furniture');
    expect(screen.getByLabelText('Supervisor').value, 'a supervisor who does not cover the department is dropped').toBe('');
    await user.click(screen.getAllByRole('button', { name: 'Forward' }).at(-1));
    expect(mocks.console.complaints.forward).toHaveBeenCalledWith(5, { departmentId: 2, supervisorId: undefined, note: undefined });
  }

  it('goes back to the list when the complaint left the manager’s departments', async () => {
    await forwardToFurniture({ id: 5, ticketId: complaint.ticketId, leftScope: true, department: { id: 2, name: 'Furniture' }, supervisor: null });
    expect(await screen.findByText('Complaint list')).toBeTruthy();
    expect(mocks.toast.success).toHaveBeenCalledWith('HHD-2026-000005 forwarded to Furniture. It is no longer in your list.');
  });

  it('stays on the page otherwise', async () => {
    await forwardToFurniture({ ...complaint, department: { id: 2, name: 'Furniture' }, supervisor: null });
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith('Complaint forwarded.'));
    expect(screen.queryByText('Complaint list')).toBeNull();
  });
});

it('the dashboard "Resolved" card opens the same group it counts', async () => {
  mocks.adminDashboard.mockReturnValue(new Promise(() => {}));
  mocks.console.dashboard.mockReturnValue(new Promise(() => {}));
  render(<AdminDashboard />, { wrapper: MemoryRouter });
  const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
  expect(links).toContain('/admin/complaints?group=resolved');
  expect(links).not.toContain('/admin/complaints?status=resolved');
});

it('every field on the policy settings has a label', () => {
  const { container } = render(
    <PolicySettings
      initial={{ autoClose: {}, reopenWindowDays: 7, reportSchedule: { timezone: 'Asia/Kolkata' }, emailEvents: {}, studentLifecycle: {}, staffSpecializations: ['Electrical'] }}
    />,
  );
  expect(screen.getByLabelText('Specializations').value).toBe('Electrical');
  const unlabelled = [...container.querySelectorAll('input, select, textarea')].filter((field) => !field.labels?.length && !field.getAttribute('aria-label'));
  expect(unlabelled.map((field) => field.id)).toEqual([]);
});
