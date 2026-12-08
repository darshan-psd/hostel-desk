import { Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Select from '@/components/ui/Select.jsx';
import { MANAGED_ROLES, ROLE_META } from '@/constants/roles.js';
import EntityFormModal from './EntityFormModal.jsx';

const SCOPE_HINT = {
  admin: 'Admins see everything; no scope needed.',
  warden: 'Wardens see complaints and students only in these hostels (or blocks). With no hostel they see nothing.',
  estate_manager: 'Leave everything empty to oversee every department and hostel.',
  supervisor: 'Supervisors receive complaints routed to these departments, and assign those departments’ staff.',
  mentor: 'Choose the classes or students of this mentor under Faculty Assignments afterwards.',
  hod: 'Choose the department of this HOD under Faculty Assignments afterwards.',
  dean: 'Choose the school of this dean under Faculty Assignments afterwards.',
};

/**
 * Create or edit a management account (including mentors, HODs and deans).
 * Hostel scopes apply to wardens (and optionally estate managers);
 * department scopes to supervisors and estate managers.
 */
export default function ManagementUserFormModal({ open, user, defaultRole = 'warden', hostels = [], departments = [], onClose, onSubmit }) {
  const editing = Boolean(user);
  const initialValues = {
    role: user?.role ?? defaultRole,
    fullName: user?.fullName ?? '',
    email: user?.email ?? '',
    mobile: user?.mobile ?? '',
    employeeCode: user?.employeeCode ?? '',
    designation: user?.designation ?? '',
    hostelScopes: (user?.hostelScopes ?? []).map((scope) => ({ hostelId: String(scope.hostelId), blockId: scope.blockId ? String(scope.blockId) : '' })),
    departmentIds: (user?.departments ?? []).map((department) => department.id),
  };

  const validate = (values) => {
    const errors = {};
    if (values.fullName.trim().length < 2) errors.fullName = 'Enter the full name';
    if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) errors.email = 'Enter a valid email address';
    if (!/^[A-Za-z0-9-]{3,30}$/.test(values.employeeCode.trim())) errors.employeeCode = 'Use 3–30 letters, digits or dashes';
    if (values.hostelScopes.some((scope) => !scope.hostelId)) errors.hostelScopes = 'Choose a hostel for every row, or remove the empty row';
    return errors;
  };

  const submit = (values) => {
    const usesHostels = values.role === 'warden' || values.role === 'estate_manager';
    const usesDepartments = values.role === 'supervisor' || values.role === 'estate_manager';
    const body = {
      fullName: values.fullName.trim(),
      email: values.email.trim(),
      mobile: values.mobile.trim() || null,
      employeeCode: values.employeeCode.trim(),
      designation: values.designation.trim() || (editing ? null : undefined),
      hostelScopes: usesHostels ? values.hostelScopes.map((scope) => ({ hostelId: Number(scope.hostelId), blockId: scope.blockId ? Number(scope.blockId) : null })) : [],
      departmentIds: usesDepartments ? values.departmentIds : [],
    };
    if (!editing) body.role = values.role;
    return onSubmit(body);
  };

  return (
    <EntityFormModal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `Edit ${user.fullName}` : 'Add management user'}
      description={editing ? `${ROLE_META[user.role]?.label}. The role cannot be changed; create a new account instead.` : 'A temporary password is generated and shown once.'}
      initialValues={initialValues}
      validate={validate}
      submitLabel={editing ? 'Save changes' : 'Create account'}
      onSubmit={submit}
    >
      {({ values, set, errors }) => {
        const role = values.role;
        const setScopes = (next) => set('hostelScopes')(next);
        return (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Role" htmlFor="mu-role" required error={errors.role}>
                <Select
                  id="mu-role"
                  value={role}
                  onChange={set('role')}
                  disabled={editing}
                  options={MANAGED_ROLES.map((value) => ({ value, label: ROLE_META[value].label }))}
                />
              </FormField>
              <FormField label="Employee ID" htmlFor="mu-code" required error={errors.employeeCode} hint="Used to sign in, along with the email.">
                <Input id="mu-code" value={values.employeeCode} onChange={set('employeeCode')} placeholder="e.g. WRD-ABH" className="uppercase" />
              </FormField>
              <FormField label="Full name" htmlFor="mu-name" required error={errors.fullName}>
                <Input id="mu-name" value={values.fullName} onChange={set('fullName')} />
              </FormField>
              <FormField label="Designation" htmlFor="mu-designation" error={errors.designation}>
                <Input id="mu-designation" value={values.designation} onChange={set('designation')} placeholder="e.g. Deputy Warden" />
              </FormField>
              <FormField label="Email" htmlFor="mu-email" required error={errors.email}>
                <Input id="mu-email" type="email" value={values.email} onChange={set('email')} />
              </FormField>
              <FormField label="Mobile" htmlFor="mu-mobile" error={errors.mobile}>
                <Input id="mu-mobile" value={values.mobile} onChange={set('mobile')} placeholder="10-digit mobile" />
              </FormField>
            </div>

            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{SCOPE_HINT[role]}</p>

            {(role === 'warden' || role === 'estate_manager') && (
              <FormField label="Hostel scope" error={errors.hostelScopes}>
                <div className="space-y-2">
                  {values.hostelScopes.map((scope, index) => {
                    const blocks = hostels.find((hostel) => String(hostel.id) === scope.hostelId)?.blocks ?? [];
                    const update = (patch) => setScopes(values.hostelScopes.map((item, i) => (i === index ? { ...item, ...patch } : item)));
                    return (
                      <div key={index} className="flex gap-2">
                        <div className="flex-1">
                          <Select
                            aria-label="Hostel"
                            value={scope.hostelId}
                            onChange={(event) => update({ hostelId: event.target.value, blockId: '' })}
                            placeholder="Choose hostel"
                            options={hostels.map((hostel) => ({ value: String(hostel.id), label: hostel.name }))}
                          />
                        </div>
                        <div className="flex-1">
                          <Select
                            aria-label="Block"
                            value={scope.blockId}
                            onChange={(event) => update({ blockId: event.target.value })}
                            placeholder="Whole hostel"
                            disabled={!scope.hostelId}
                            options={blocks.map((block) => ({ value: String(block.id), label: block.name }))}
                          />
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Remove hostel"
                          leftIcon={Trash2}
                          onClick={() => setScopes(values.hostelScopes.filter((_, i) => i !== index))}
                        />
                      </div>
                    );
                  })}
                  <Button variant="secondary" size="sm" leftIcon={Plus} onClick={() => setScopes([...values.hostelScopes, { hostelId: '', blockId: '' }])}>
                    Add hostel
                  </Button>
                </div>
              </FormField>
            )}

            {(role === 'supervisor' || role === 'estate_manager') && (
              <FormField label="Departments" error={errors.departmentIds}>
                <div className="grid gap-2 sm:grid-cols-2">
                  {departments.map((department) => {
                    const checked = values.departmentIds.includes(department.id);
                    return (
                      <label key={department.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-4 rounded border-slate-300"
                          checked={checked}
                          onChange={() =>
                            set('departmentIds')(checked ? values.departmentIds.filter((id) => id !== department.id) : [...values.departmentIds, department.id])
                          }
                        />
                        {department.name}
                        {!department.isActive && <span className="text-xs text-slate-400">(inactive)</span>}
                      </label>
                    );
                  })}
                </div>
              </FormField>
            )}
          </div>
        );
      }}
    </EntityFormModal>
  );
}
