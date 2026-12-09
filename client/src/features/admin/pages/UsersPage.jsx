import { useState } from 'react';
import { KeyRound, PencilLine, Power, UserPlus, UsersRound } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { ACADEMIC_ROLES, MANAGED_ROLES, ROLE_META } from '@/constants/roles.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatRelative } from '@/utils/format.js';
import ManagementUserFormModal from '../components/ManagementUserFormModal.jsx';
import TempPasswordDialog from '../components/TempPasswordDialog.jsx';
import { useLookups } from '../hooks/useLookups.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const ROLE_TONES = { admin: 'indigo', warden: 'violet', estate_manager: 'teal', supervisor: 'blue', mentor: 'cyan', hod: 'orange', ad: 'amber', dean: 'rose' };

const scopeText = (user) => {
  const hostels = user.hostelScopes?.map((scope) => (scope.blockName ? `${scope.hostelCode} · ${scope.blockName}` : scope.hostelCode)) ?? [];
  const departments = user.departments?.map((department) => department.name) ?? [];
  const parts = [...hostels, ...departments];
  if (parts.length) return parts.join(', ');
  if (user.role === 'admin' || user.role === 'estate_manager') return 'Everything';
  if (ACADEMIC_ROLES.includes(user.role)) return 'Set under Faculty Assignments';
  return user.role === 'warden' ? 'No hostel assigned' : 'Directly assigned complaints';
};

const PLURAL = { mentor: 'Mentors', hod: 'Heads of Department', ad: 'ADs (Associate Deans)', dean: 'Deans', warden: 'Hostel Wardens' };

/** Management accounts with their scopes. `role` limits the page to one kind of account. */
export default function UsersPage({ role }) {
  const title = PLURAL[role] ?? 'Management users';
  useDocumentTitle(title);
  const toast = useToast();
  const { user: me } = useAuth();
  const lookups = useLookups();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'role', 'status']);
  const { data, loading, error, reload } = useAsync((signal) => adminApi.users.list({ ...filters, ...(role && { role }), page, pageSize: PAGE_SIZE }, { signal }), [queryKey, role]);
  const [dialog, setDialog] = useState(null);
  const [password, setPassword] = useState(null);
  const [busy, setBusy] = useState(false);

  const columns = [
    {
      key: 'name',
      header: 'User',
      primary: true,
      render: (row) => (
        <div className="flex items-center gap-3">
          <Avatar name={row.fullName} />
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900">{row.fullName}</p>
            <p className="truncate text-xs text-slate-500">
              <span className="font-mono">{row.employeeCode ?? '—'}</span> · {row.email}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (row) => (
        <div>
          <Badge tone={ROLE_TONES[row.role] ?? 'gray'}>{ROLE_META[row.role]?.short ?? row.role}</Badge>
          {row.designation && <p className="mt-0.5 text-xs text-slate-500">{row.designation}</p>}
        </div>
      ),
    },
    { key: 'scope', header: 'Scope', render: (row) => <span className="text-sm text-slate-600">{scopeText(row)}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={row.isActive ? 'green' : 'gray'}>{row.isActive ? 'Active' : 'Inactive'}</Badge>
          {row.mustChangePassword && <Badge tone="amber">Temp password</Badge>}
        </div>
      ),
    },
    { key: 'lastLogin', header: 'Last sign-in', hideOnMobile: true, render: (row) => (row.lastLoginAt ? formatRelative(row.lastLoginAt) : <span className="text-slate-400">Never</span>) },
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" leftIcon={PencilLine} aria-label={`Edit ${row.fullName}`} onClick={() => setDialog({ type: 'edit', user: row })} />
          <Button size="sm" variant="ghost" leftIcon={KeyRound} aria-label={`Reset password for ${row.fullName}`} onClick={() => setDialog({ type: 'reset', user: row })} />
          {row.id !== me.id && (
            <Button size="sm" variant="ghost" leftIcon={Power} aria-label={row.isActive ? `Deactivate ${row.fullName}` : `Activate ${row.fullName}`} onClick={() => setDialog({ type: 'status', user: row })} />
          )}
        </div>
      ),
    },
  ];

  const runConfirm = async (action, message) => {
    setBusy(true);
    try {
      const result = await action();
      toast.success(message);
      setDialog(null);
      reload();
      return result;
    } catch (err) {
      toast.error(getErrorMessage(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={title}
        description={
          ACADEMIC_ROLES.includes(role)
            ? 'Create the accounts here, then choose who they approve for under Faculty Assignments.'
            : role === 'warden'
              ? 'A warden is told about approved outpasses of the hostels in their scope.'
              : 'Admins, wardens, estate managers, supervisors, mentors, HODs and deans. Each sees only their own hostels, departments or students.'
        }
        actions={
          <>
            {ACADEMIC_ROLES.includes(role) && <Button variant="secondary" to={`/admin/outpass-assignments?tab=${role}`}>Faculty assignments</Button>}
            <Button leftIcon={UserPlus} onClick={() => setDialog({ type: 'create' })}>
              Add {role ? ROLE_META[role].short : 'user'}
            </Button>
          </>
        }
      />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-72" value={filters.search} onSearch={(search) => update({ search })} placeholder="Name, email, employee ID…" />
        {!role && <FilterSelect label="Role" allLabel="All roles" value={filters.role} onChange={(role) => update({ role })} options={MANAGED_ROLES.map((value) => ({ value, label: ROLE_META[value].label }))} />}
        <FilterSelect
          label="Status"
          allLabel="Active or inactive"
          value={filters.status}
          onChange={(status) => update({ status })}
          options={[
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
          ]}
        />
      </FilterBar>
      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={data?.items}
          loading={loading}
          error={error}
          onRetry={reload}
          empty={{ icon: UsersRound, title: activeCount ? 'No users match these filters' : role ? `No ${PLURAL[role]} yet` : 'No management users yet' }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}

      {(dialog?.type === 'create' || dialog?.type === 'edit') && (
        <ManagementUserFormModal
          open
          user={dialog.user}
          defaultRole={role}
          hostels={lookups.data?.hostels}
          departments={lookups.data?.departments}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            if (dialog.type === 'edit') {
              await adminApi.users.update(dialog.user.id, body);
              toast.success('User updated.');
            } else {
              const result = await adminApi.users.create(body);
              setPassword({ name: result.user.fullName, loginId: result.user.employeeCode ?? result.user.email, password: result.temporaryPassword });
            }
            setDialog(null);
            reload();
          }}
        />
      )}
      {dialog?.type === 'reset' && (
        <ConfirmDialog
          open
          tone="primary"
          title={`Reset ${dialog.user.fullName}'s password?`}
          message="A new temporary password is generated and shown once. They must choose a new one at next sign-in, and their other sessions are signed out."
          confirmLabel="Reset password"
          loading={busy}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const target = dialog.user;
            const result = await runConfirm(() => adminApi.users.resetPassword(target.id), 'Password reset.');
            if (result) setPassword({ name: target.fullName, loginId: target.employeeCode ?? target.email, password: result.temporaryPassword });
          }}
        />
      )}
      {dialog?.type === 'status' && (
        <ConfirmDialog
          open
          tone={dialog.user.isActive ? 'danger' : 'primary'}
          title={dialog.user.isActive ? `Deactivate ${dialog.user.fullName}?` : `Activate ${dialog.user.fullName}?`}
          message={
            dialog.user.isActive
              ? `They are signed out and can no longer sign in. Their history is kept.${dialog.user.openSupervised ? ` They supervise ${dialog.user.openSupervised} open complaint(s), which will be listed as having no supervisor until you forward them to someone else.` : ''}`
              : 'They can sign in again.'
          }
          confirmLabel={dialog.user.isActive ? 'Deactivate' : 'Activate'}
          loading={busy}
          onClose={() => setDialog(null)}
          onConfirm={() => runConfirm(() => adminApi.users.setStatus(dialog.user.id, !dialog.user.isActive), dialog.user.isActive ? 'User deactivated.' : 'User activated.')}
        />
      )}
      {password && <TempPasswordDialog open name={password.name} loginId={password.loginId} password={password.password} onClose={() => setPassword(null)} />}
    </>
  );
}
