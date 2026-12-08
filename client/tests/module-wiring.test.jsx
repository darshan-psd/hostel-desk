// Links between the role portals, the reports and the lists they open.
import { matchRoutes, MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATION } from '@/config/navigation.js';
import StaffFormModal from '@/features/admin/components/StaffFormModal.jsx';
import AdminComplaintsPage from '@/features/admin/pages/AdminComplaintsPage.jsx';
import ManageDashboard from '@/features/manage/pages/ManageDashboard.jsx';
import { complaintListLink } from '@/features/reports/reportUtils.js';
import { router } from '@/routes/router.jsx';

const mocks = vi.hoisted(() => ({
  role: 'estate_manager',
  api: { dashboard: vi.fn(), complaints: { list: vi.fn(), lookups: vi.fn() } },
}));
vi.mock('@/hooks/useConsole.js', () => ({ useConsole: () => ({ role: mocks.role, base: '/estate', isAdmin: false, api: mocks.api }) }));
vi.mock('@/hooks/useAuth.js', () => ({ useAuth: () => ({ user: { id: 1, role: mocks.role, fullName: 'Test User' } }) }));

const isPage = (path) => {
  const matches = matchRoutes(router.routes, path);
  return Boolean(matches) && matches.at(-1).route.path !== '*';
};

describe('navigation', () => {
  it.each(Object.entries(NAVIGATION))('every %s sidebar item opens a page', (_role, sections) => {
    const broken = sections.flatMap((section) => section.items).filter((item) => !isPage(item.to));
    expect(broken.map((item) => item.to)).toEqual([]);
  });

  it('has no complaint-limit page', () => {
    expect(isPage('/admin/complaint-limits')).toBe(false);
    expect(isPage('/warden/complaint-limits')).toBe(false);
  });
});

describe('complaintListLink', () => {
  const period = { start: '2026-12-01', end: '2026-12-08' };
  const query = (filters, drill) => {
    const link = complaintListLink('/admin', period, filters, drill);
    return link && Object.fromEntries(new URLSearchParams(link.split('?')[1]));
  };

  it('carries every report filter to the list', () => {
    const filters = { hostelId: '1', blockId: '2', floorId: '3', roomId: '4', categoryId: '5', staffId: '6', priority: ['high', 'low'] };
    expect(query(filters, { group: 'resolved' })).toEqual({
      from: '2026-12-01', to: '2026-12-08', hostelId: '1', blockId: '2', floorId: '3', roomId: '4', categoryId: '5', workedById: '6', priority: 'high,low', group: 'resolved',
    });
  });

  it('combines a status figure with the status filter', () => {
    expect(query({ status: ['in_progress', 'closed'] }, { status: 'in_progress,admin_review' }).status).toBe('in_progress');
    expect(query({ status: ['closed'] }, { group: 'resolved' })).toMatchObject({ status: 'closed', group: 'resolved' });
    expect(query({ status: ['closed'] }, { status: 'submitted' })).toBeUndefined();
  });
});

describe('dashboard and list', () => {
  beforeEach(() => {
    mocks.api.complaints.list.mockResolvedValue({ items: [], meta: { total: 0, totalPages: 0 } });
    mocks.api.complaints.lookups.mockResolvedValue({ categories: [], hostels: [], staff: [], departments: [], supervisors: [], stateClassifications: [] });
  });

  it('the cards open exactly what they count', async () => {
    mocks.api.dashboard.mockResolvedValue({
      today: '2026-12-08', scope: { label: 'All', hostels: [], departments: [] }, cards: { today: 2, escalated: 1 },
      charts: { byStatus: {}, byPriority: {}, byCategory: [], byDepartment: [], byHostel: [], monthly: [] }, urgent: [], oldestOpen: [],
    });
    render(<ManageDashboard />, { wrapper: MemoryRouter });
    await screen.findByText('View escalated');
    const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links).toContain('/estate/complaints?from=2026-12-08&to=2026-12-08');
    expect(links).toContain('/estate/complaints?group=open&escalated=true');
  });

  it.each([
    ['group=resolved', 'Status', 'Resolved, verified or closed'],
    ['status=in_progress,admin_review', 'Status', 'In Progress, Pending Verification'],
    ['priority=high,low', 'Priority', 'High, Low'],
  ])('the list shows the filter it was opened with (%s)', async (search, label, shown) => {
    render(<MemoryRouter initialEntries={[`/estate/complaints?${search}`]}><AdminComplaintsPage /></MemoryRouter>);
    const select = await screen.findByLabelText(label);
    expect(select.selectedOptions[0].textContent).toBe(shown);
  });
});

it('adding staff sends the department, taken from the category unless changed', async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn().mockResolvedValue();
  const lookups = {
    categories: [{ id: 7, name: 'Electrical', departmentId: 3 }],
    departments: [{ id: 3, name: 'Electrical Maintenance', isActive: true }, { id: 4, name: 'Old', isActive: false }],
    hostels: [],
    staffSpecializations: ['Electrician'],
  };
  render(<StaffFormModal lookups={lookups} onClose={() => {}} onSubmit={onSubmit} />);
  await user.type(screen.getByLabelText(/Full name/), 'Anil Das');
  await user.type(screen.getByLabelText(/Staff ID/), 'STF-E09');
  await user.type(screen.getByLabelText(/Email/), 'anil@example.com');
  await user.type(screen.getByLabelText(/Mobile/), '9876500000');
  await user.selectOptions(screen.getByLabelText(/Maintenance category/), '7');
  expect(screen.getByLabelText(/^Department/).value).toBe('3');
  expect(screen.queryByRole('option', { name: 'Old' })).toBeNull();
  await user.selectOptions(screen.getByLabelText(/Specialization/), 'Electrician');
  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 7, departmentId: 3, specialization: 'Electrician' })));
});
