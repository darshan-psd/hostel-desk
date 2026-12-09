// Outpass portals: the fixed approval order, who gets which action, and figures that match their lists.
import { matchRoutes, MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applicationForm } from '@/api/outpass.api.js';
import { NAVIGATION } from '@/config/navigation.js';
import { getPostLoginPath } from '@/constants/roles.js';
import { ToastContext } from '@/context/toast-context.js';
import OutpassTable from '@/features/outpass/components/OutpassTable.jsx';
import { OutpassTimeline } from '@/features/outpass/components/OutpassUI.jsx';
import { figureLink, wallTime, when } from '@/features/outpass/outpassMeta.js';
import ApplyOutpassPage from '@/features/outpass/pages/ApplyOutpassPage.jsx';
import OutpassDetailPage from '@/features/outpass/pages/OutpassDetailPage.jsx';
import { router } from '@/routes/router.jsx';

const mocks = vi.hoisted(() => ({ role: 'student', get: vi.fn(), approve: vi.fn(), reject: vi.fn(), options: vi.fn(), save: vi.fn(), preview: vi.fn() }));
vi.mock('@/hooks/useAuth.js', () => ({ useAuth: () => ({ user: { id: 1, role: mocks.role, fullName: 'Test User' } }) }));
vi.mock('@/api/outpass.api.js', async (original) => {
  const actual = await original();
  const portal = { get: mocks.get, approve: mocks.approve, reject: mocks.reject };
  return { ...actual, outpassApiFor: () => portal, outpassApi: { options: mocks.options, save: mocks.save }, workflowPreview: mocks.preview };
});

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
const CAN = { decide: false, edit: false, cancel: false, generate: false, download: false, revoke: false, reassign: false, acknowledge: false };
const outpass = (changes = {}) => ({
  id: 7, outpassNumber: 'DSU-OP-2026-000007', status: 'PENDING_MENTOR', documentStatus: 'NOT_GENERATED', type: { id: 1, name: 'Home Visit' },
  student: { id: 3, name: 'Arun Kumar', registerNumber: 'U23CS001', department: 'CSE', academicYear: 3, section: 'A', hostel: 'Abdul Kalam', room: '101' },
  reason: 'Family function', destination: 'Trichy', exitAt: '2026-12-11T10:30:00Z', returnAt: '2026-12-13T12:30:00Z', submittedAt: '2026-12-08T04:30:00Z',
  approvals: [1, 2, 3].map((level) => ({ level, name: `Approver ${level}`, status: level === 1 ? 'PENDING' : 'WAITING', receivedAt: level === 1 ? '2026-12-08T04:30:00Z' : null })),
  wardenNotification: null, attachments: [], history: [], timeline: [], document: null, ...changes, can: { ...CAN, ...changes.can },
});
const show = (element, path = '/', route = '*') => render(
  <ToastContext.Provider value={toast}><MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={element} /><Route path="*" element={null} /></Routes></MemoryRouter></ToastContext.Provider>,
);
const opens = (path) => matchRoutes(router.routes, path)?.at(-1).route.path !== '*';
const labels = (role) => NAVIGATION[role].flatMap((section) => section.items).map((item) => item.label);

beforeEach(() => vi.clearAllMocks());

describe('portals', () => {
  it.each(['student', 'mentor', 'hod', 'dean', 'warden', 'admin'])('notification links open in the %s portal', (role) => {
    expect(opens(`/${role}/outpasses/7`)).toBe(true);
  });

  it('approvers land in their own portal', () => {
    expect(['mentor', 'hod', 'dean'].map((role) => getPostLoginPath({ role }))).toEqual(['/mentor', '/hod', '/dean']);
  });

  it('wardens get the final-approval modules, and nobody gets gate or overdue pages', () => {
    expect(labels('warden')).toEqual(expect.arrayContaining(['Warden Dashboard', 'Student Management', 'Outpass Requests', 'Approved Outpasses', 'Rejected Outpasses', 'Hostel Complaints', 'Notifications', 'My Profile']));
    const all = Object.keys(NAVIGATION).flatMap(labels);
    expect(all.filter((label) => /overdue|extension|gate|scanner|location|outside|entry|movement/i.test(label))).toEqual([]);
  });
});

describe('figures and times', () => {
  it('a figure opens its list with the same filters, and has no link when they contradict', () => {
    expect(figureLink('/admin/outpasses', { departmentId: '2', status: '' }, { status: 'PENDING_HOD' })).toBe('/admin/outpasses?departmentId=2&status=PENDING_HOD');
    expect(figureLink('/admin/outpasses', { status: 'APPROVED' }, { status: 'PENDING_HOD' })).toBeUndefined();
  });

  it('shows and edits university time whatever the browser timezone is', () => {
    expect(wallTime('2026-12-11T10:30:00Z')).toBe('2026-12-11T16:00');
    expect(when('2026-12-11T10:30:00Z')).toMatch(/11 Dec 2026.*4:00/);
  });

  it('sends files in the field the server reads', () => {
    const form = applicationForm({ reason: 'x', submit: true, previousOutpassId: undefined }, [new File(['a'], 'a.pdf')]);
    expect(form.getAll('attachments')).toHaveLength(1);
    expect(form.get('submit')).toBe('true');
    expect(form.has('previousOutpassId')).toBe(false);
  });
});

describe('actions', () => {
  // The server names the next stage: it depends on the day type (holidays skip the Dean) and on emergencies.
  it.each([
    ['mentor', 'HOD', {}, 'Approve & Forward to HOD'], ['hod', 'AD', {}, 'Approve & Forward to AD'], ['ad', 'Dean', {}, 'Approve & Forward to Dean'],
    ['ad', 'Hostel Warden', { dayType: 'HOLIDAY' }, 'Approve & Forward to Hostel Warden'], ['dean', 'Hostel Warden', {}, 'Approve & Forward to Hostel Warden'],
    ['dean', 'Hostel Warden', { status: 'PENDING_EMERGENCY_APPROVAL', requestType: 'EMERGENCY' }, 'Authorize Emergency'], ['warden', null, {}, 'Final Approve'],
  ])('%s (next: %s) sees the right action', async (role, nextStage, changes, label) => {
    mocks.role = role;
    mocks.get.mockResolvedValue(outpass({ nextStage, ...changes, can: { decide: true } }));
    show(<OutpassDetailPage />, '/x/7', '/x/:id');
    expect(await screen.findByRole('button', { name: label })).toBeTruthy();
  });

  it('a rejection needs remarks', async () => {
    const user = userEvent.setup();
    mocks.role = 'dean';
    mocks.get.mockResolvedValue(outpass({ can: { decide: true } }));
    mocks.reject.mockResolvedValue({ data: outpass({ status: 'REJECTED_BY_DEAN' }), message: 'Rejected' });
    show(<OutpassDetailPage />, '/x/7', '/x/:id');
    await user.click(await screen.findByRole('button', { name: 'Reject Application' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Reject Application' }));
    expect(mocks.reject).not.toHaveBeenCalled();
    await user.type(dialog.getByRole('textbox'), 'Exams that week');
    await user.click(dialog.getByRole('button', { name: 'Reject Application' }));
    await waitFor(() => expect(mocks.reject).toHaveBeenCalledWith(7, 'Exams that week'));
  });

  it('the student can generate only after the Dean has approved', async () => {
    mocks.role = 'student';
    mocks.get.mockResolvedValue(outpass({ status: 'PENDING_DEAN', can: { cancel: true } }));
    const { unmount } = show(<OutpassDetailPage />, '/x/7', '/x/:id');
    expect((await screen.findByRole('button', { name: 'Generate Outpass' })).disabled).toBe(true);
    expect(screen.getByText('Awaiting final approval from the Hostel Warden.')).toBeTruthy();
    unmount();
    mocks.get.mockResolvedValue(outpass({ status: 'APPROVED', can: { generate: true } }));
    show(<OutpassDetailPage />, '/x/7', '/x/:id');
    expect((await screen.findByRole('button', { name: 'Generate Outpass' })).disabled).toBe(false);
  });

  it('a warden decides only what is assigned to them', () => {
    mocks.role = 'warden';
    show(<OutpassTable data={[outpass({ outpassNumber: 'DSU-OP-2026-000001', status: 'PENDING_WARDEN', can: { decide: true } }), outpass({ id: 8, outpassNumber: 'DSU-OP-2026-000002', status: 'PENDING_WARDEN', can: { decide: false } })]} />);
    expect(screen.getAllByRole('button', { name: 'Approve DSU-OP-2026-000001' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Approve DSU-OP-2026-000002' })).toBeNull();
  });

  it('a warden can acknowledge a legacy notice and download, without deciding', () => {
    mocks.role = 'warden';
    show(<OutpassTable data={[outpass({ status: 'APPROVED', wardenNotification: { id: 5, status: 'SENT', readAt: null }, can: { acknowledge: true, download: true } })]} />);
    expect(screen.getAllByRole('button', { name: /^Acknowledge/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^(Approve|Reject)/ })).toBeNull();
  });
});

it('the timeline marks the warden step as information only', () => {
  render(<OutpassTimeline steps={[{ key: 'dean', label: 'Dean approval', state: 'done', name: 'Dr. Dean', remarks: 'Travel safely' }, { key: 'warden', label: 'Hostel Warden informed', state: 'done', informational: true }]} emailStatus="failed" />);
  expect(screen.getByText('Information only')).toBeTruthy();
  expect(screen.getByText('Travel safely')).toBeTruthy();
  expect(screen.getByText('Email failed')).toBeTruthy();
});

describe('application form', () => {
  beforeEach(() => mocks.preview.mockResolvedValue({ dayType: 'WORKING_DAY', dayTypeLabel: 'Working day', rule: { name: 'Default: working day' }, stages: [] }));
  const options = (problems = []) => ({
    profile: { name: 'Arun Kumar', registerNumber: 'U23CS001' }, authorities: { mentor: 'M', hod: 'H', dean: 'D', warden: 'W' }, problems,
    types: [{ id: 1, name: 'Home Visit' }, { id: 2, name: 'Medical', requiresAttachment: true, requiresEmergencyContact: true }],
    policy: { maxDurationHours: 72, minNoticeHours: 2, maxAdvanceDays: 30, maxAttachments: 3, maxFileMb: 5, declaration: 'I declare this is true.' },
  });

  it('checks the type’s requirements and the declaration, then submits', async () => {
    const user = userEvent.setup();
    mocks.options.mockResolvedValue(options());
    mocks.save.mockResolvedValue({ data: { id: 9 }, message: 'Submitted' });
    show(<ApplyOutpassPage />, '/student/outpasses/new', '/student/outpasses/new');
    await user.selectOptions(await screen.findByLabelText(/Outpass type/), '2');
    await user.click(screen.getByRole('button', { name: 'Submit application' }));
    expect(screen.getByText('This outpass type needs a supporting document')).toBeTruthy();
    expect(screen.getByText('An emergency contact is required for this request')).toBeTruthy();
    expect(screen.getByText('Please confirm the declaration')).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText(/Outpass type/), '1');
    await user.type(screen.getByLabelText(/Destination/), 'Trichy');
    await user.type(screen.getByLabelText(/Exit date/), '2026-12-11T16:00');
    await user.type(screen.getByLabelText(/Return date/), '2026-12-13T18:00');
    await user.type(screen.getByLabelText(/^Reason/), 'Family function');
    await user.click(screen.getByLabelText('I declare this is true.'));
    await user.click(screen.getByRole('button', { name: 'Submit application' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(undefined, expect.objectContaining({ typeId: '1', exitAt: '2026-12-11T16:00', returnAt: '2026-12-13T18:00', submit: true, declaration: true }), []));
  });

  it('previews the route for the exit date and requires an emergency reason', async () => {
    const user = userEvent.setup();
    mocks.options.mockResolvedValue(options());
    mocks.save.mockResolvedValue({ data: { id: 9 }, message: 'Submitted' });
    mocks.preview.mockResolvedValue({
      dayType: 'HOLIDAY', dayTypeLabel: 'Holiday', rule: { name: 'Sunday' },
      stages: [{ key: 'MENTOR', label: 'Mentor', state: 'PENDING' }, { key: 'DEAN', label: 'Dean', state: 'SKIPPED_BY_POLICY' }],
    });
    show(<ApplyOutpassPage />, '/student/outpasses/new', '/student/outpasses/new');
    expect(await screen.findByText('Choose the exit date to see who must approve.')).toBeTruthy();
    await user.type(screen.getByLabelText(/Exit date/), '2026-12-13T16:00');
    expect(await screen.findByText('Dean · Skipped by policy')).toBeTruthy();
    expect(mocks.preview).toHaveBeenLastCalledWith('2026-12-13', 'NORMAL', expect.anything());

    await user.selectOptions(screen.getByLabelText(/Request type/), 'EMERGENCY');
    await waitFor(() => expect(mocks.preview).toHaveBeenLastCalledWith('2026-12-13', 'EMERGENCY', expect.anything()));
    await user.click(screen.getByRole('button', { name: 'Submit application' }));
    expect(screen.getByText('Explain the emergency (at least 5 characters)')).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('a student without all approvers can save a draft but not submit', async () => {
    mocks.options.mockResolvedValue(options([{ key: 'dean', message: 'No Dean is assigned.' }]));
    show(<ApplyOutpassPage />, '/student/outpasses/new', '/student/outpasses/new');
    expect(await screen.findByText('No Dean is assigned.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit application' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Save draft' }).disabled).toBe(false);
  });
});
