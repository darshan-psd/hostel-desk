import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PasswordInput from '@/components/ui/PasswordInput.jsx';
import Select from '@/components/ui/Select.jsx';
import { STAFF_AVAILABILITY } from '@/constants/roles.js';
import { toOptions } from '../hooks/useLookups.js';
import EntityFormModal from './EntityFormModal.jsx';

const AVAILABILITY_OPTIONS = Object.entries(STAFF_AVAILABILITY).map(([value, meta]) => ({ value, label: meta.label }));

function validate(values, isNew) {
  const errors = {};
  if (values.fullName.trim().length < 2) errors.fullName = 'Enter the full name';
  if (!/^[A-Za-z0-9-]{2,30}$/.test(values.staffCode.trim())) errors.staffCode = 'Use 2–30 letters, numbers or dashes';
  if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) errors.email = 'Enter a valid email address';
  if (!/^\+?[0-9]{10,15}$/.test(values.mobile.replace(/[\s-]/g, ''))) errors.mobile = 'Enter a valid mobile number';
  if (isNew && values.password && (values.password.length < 8 || !/[A-Za-z]/.test(values.password) || !/\d/.test(values.password))) {
    errors.password = 'At least 8 characters with a letter and a number, or leave blank';
  }
  return errors;
}

/** Create or edit a maintenance staff account (admin only; staff can't self-register). */
export default function StaffFormModal({ staff, lookups, onClose, onSubmit }) {
  const isNew = !staff;
  const hostels = lookups?.hostels ?? [];
  const departments = (lookups?.departments ?? []).filter((department) => department.isActive || department.id === staff?.departmentId);
  const specializations = [...new Set([...(lookups?.staffSpecializations ?? []), staff?.specialization].filter(Boolean))];
  return (
    <EntityFormModal
      open
      size="lg"
      onClose={onClose}
      title={isNew ? 'Add maintenance staff' : `Edit ${staff.fullName}`}
      description={isNew ? 'They will be asked to choose their own password at first sign-in.' : undefined}
      submitLabel={isNew ? 'Create account' : 'Save changes'}
      initialValues={{
        fullName: staff?.fullName ?? '',
        staffCode: staff?.staffCode ?? '',
        email: staff?.email ?? '',
        mobile: staff?.mobile ?? '',
        categoryId: staff?.category?.id ?? '',
        departmentId: staff?.departmentId ?? '',
        specialization: staff?.specialization ?? '',
        hostelId: staff?.hostel?.id ?? '',
        blockId: staff?.block?.id ?? '',
        availability: staff?.availability ?? 'available',
        password: '',
        isActive: staff?.isActive ?? true,
      }}
      validate={(values) => validate(values, isNew)}
      onSubmit={(values) =>
        onSubmit({
          fullName: values.fullName.trim(),
          staffCode: values.staffCode.trim(),
          email: values.email.trim(),
          mobile: values.mobile.trim(),
          categoryId: values.categoryId ? Number(values.categoryId) : null,
          departmentId: values.departmentId ? Number(values.departmentId) : null,
          specialization: values.specialization || null,
          hostelId: values.hostelId ? Number(values.hostelId) : null,
          blockId: values.blockId ? Number(values.blockId) : null,
          availability: values.availability,
          ...(isNew ? { password: values.password || '', isActive: values.isActive } : {}),
        })
      }
    >
      {({ values, set, errors }) => {
        const blocks = hostels.find((hostel) => String(hostel.id) === String(values.hostelId))?.blocks ?? [];
        return (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Full name" htmlFor="staff-name" error={errors.fullName} required>
              <Input id="staff-name" value={values.fullName} onChange={set('fullName')} error={errors.fullName} autoFocus />
            </FormField>
            <FormField label="Staff ID" htmlFor="staff-code" error={errors.staffCode} required hint="Used to sign in, e.g. STF-E02">
              <Input id="staff-code" className="uppercase" value={values.staffCode} onChange={set('staffCode')} error={errors.staffCode} />
            </FormField>
            <FormField label="Email" htmlFor="staff-email" error={errors.email} required>
              <Input id="staff-email" type="email" value={values.email} onChange={set('email')} error={errors.email} />
            </FormField>
            <FormField label="Mobile" htmlFor="staff-mobile" error={errors.mobile} required>
              <Input id="staff-mobile" type="tel" value={values.mobile} onChange={set('mobile')} error={errors.mobile} />
            </FormField>
            <FormField label="Maintenance category" htmlFor="staff-category" error={errors.categoryId}>
              <Select
                id="staff-category"
                placeholder="General (any)"
                options={toOptions(lookups?.categories)}
                value={values.categoryId}
                onChange={(event) => {
                  set('categoryId')(event);
                  const category = lookups?.categories?.find((item) => String(item.id) === event.target.value);
                  if (departments.some((department) => department.id === category?.departmentId)) set('departmentId')(category.departmentId);
                }}
              />
            </FormField>
            <FormField label="Department" htmlFor="staff-department" error={errors.departmentId} hint="Its supervisor can assign work to them.">
              <Select id="staff-department" placeholder="None (any supervisor)" options={toOptions(departments)} value={values.departmentId} onChange={set('departmentId')} />
            </FormField>
            <FormField label="Specialization" htmlFor="staff-specialization" error={errors.specialization}>
              <Select id="staff-specialization" placeholder="Not set" options={specializations.map((value) => ({ value, label: value }))} value={values.specialization} onChange={set('specialization')} />
            </FormField>
            <FormField label="Assigned hostel" htmlFor="staff-hostel" error={errors.hostelId}>
              <Select
                id="staff-hostel"
                placeholder="All hostels"
                options={toOptions(hostels)}
                value={values.hostelId}
                onChange={(event) => {
                  set('hostelId')(event);
                  set('blockId')('');
                }}
              />
            </FormField>
            <FormField label="Assigned block" htmlFor="staff-block" error={errors.blockId}>
              <Select id="staff-block" placeholder="All blocks" options={toOptions(blocks)} value={values.blockId} onChange={set('blockId')} disabled={!values.hostelId} />
            </FormField>
            <FormField label="Availability" htmlFor="staff-availability">
              <Select id="staff-availability" options={AVAILABILITY_OPTIONS} value={values.availability} onChange={set('availability')} />
            </FormField>
            {isNew && (
              <FormField label="Initial password" htmlFor="staff-password" error={errors.password} hint="Leave blank to generate a secure temporary password.">
                <PasswordInput id="staff-password" autoComplete="new-password" value={values.password} onChange={set('password')} error={errors.password} />
              </FormField>
            )}
            {isNew && (
              <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={values.isActive} onChange={set('isActive')} />
                Account active (can sign in immediately)
              </label>
            )}
          </div>
        );
      }}
    </EntityFormModal>
  );
}
