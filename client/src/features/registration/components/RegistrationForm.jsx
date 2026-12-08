import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, IdCard, Mail, Phone, UserRound } from 'lucide-react';
import { registrationApi } from '@/api/registration.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PasswordInput from '@/components/ui/PasswordInput.jsx';
import Select from '@/components/ui/Select.jsx';
import PasswordRequirements from '@/features/account/components/PasswordRequirements.jsx';
import { passwordError } from '@/features/account/passwordRules.js';
import { getErrorCode, getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import { formatAcademicYear } from '@/utils/format.js';
import RoomSummaryCard from './RoomSummaryCard.jsx';

const YEARS = [1, 2, 3, 4, 5, 6].map((year) => ({ value: year, label: formatAcademicYear(year) }));
const SIGN_IN_CODES = ['ALREADY_REGISTERED', 'EMAIL_IN_USE'];
const PLACEMENT_FIELDS = ['roomNumber', 'blockCode', 'qrToken', 'hostelQrToken'];

function validate(values) {
  const errors = {};
  if (values.fullName.trim().length < 2) errors.fullName = 'Enter your full name as in college records';
  if (!/^[A-Za-z0-9/-]{3,30}$/.test(values.registerNumber.trim())) errors.registerNumber = 'Enter a valid register number';
  if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) errors.email = 'Enter a valid email address';
  if (!/^\+?[0-9]{10,15}$/.test(values.mobile.replace(/[\s-]/g, ''))) errors.mobile = 'Enter a valid mobile number (10–15 digits)';
  if (!values.department) errors.department = 'Choose your department';
  if (!values.academicYear) errors.academicYear = 'Choose your academic year';
  const policy = passwordError(values.password);
  if (policy) errors.password = policy === 'Enter a new password' ? 'Choose a password' : policy;
  if (values.confirmPassword !== values.password) errors.confirmPassword = 'Passwords do not match';
  return errors;
}

/**
 * Personal and academic details + password. The room comes from the QR code:
 * `placement` is `{ qrToken }` for a room code, or `{ hostelQrToken, blockCode, roomNumber }`
 * for the hostel code plus the room the student chose (`onChangeRoom` goes back to the picker).
 */
export default function RegistrationForm({ placement, room, departments, values, onValuesChange, onStarted, onChangeRoom, stepLabel = 'Step 1 of 2' }) {
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (field) => (event) => {
    onValuesChange({ ...values, [field]: event.target.value });
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError(null);
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => document.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }

    setSubmitting(true);
    try {
      const verification = await registrationApi.start({
        ...placement,
        fullName: values.fullName.trim(),
        registerNumber: values.registerNumber.trim(),
        department: values.department,
        academicYear: Number(values.academicYear),
        email: values.email.trim(),
        mobile: values.mobile.trim(),
      });
      onStarted(verification);
    } catch (error) {
      const fields = getFieldErrors(error);
      // Problems with the QR code or chosen room have no input on this form — show them above it.
      const placementMessage = PLACEMENT_FIELDS.map((field) => fields[field]).find(Boolean);
      const formFields = Object.fromEntries(Object.entries(fields).filter(([field]) => !PLACEMENT_FIELDS.includes(field)));
      setErrors(formFields);
      if (placementMessage) setFormError({ code: 'ROOM_UNAVAILABLE', message: placementMessage });
      else if (!Object.keys(formFields).length) setFormError({ code: getErrorCode(error), message: getErrorMessage(error) });
      setSubmitting(false);
    }
  };

  return (
    <div>
      <p className="text-sm font-semibold text-brand-600">{stepLabel}</p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">Create your student account</h1>
      <p className="mt-2 text-[15px] text-slate-500">
        Enter your details exactly as they appear in college records. We&apos;ll verify them and send a code to your
        college email.
      </p>

      <div className="mt-6">
        <RoomSummaryCard room={room} onChange={onChangeRoom} />
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
        {formError && (
          <Alert tone="error">
            {formError.message}
            {SIGN_IN_CODES.includes(formError.code) && (
              <>
                {' '}
                <Link to="/login" className="font-semibold underline underline-offset-2">
                  Sign in
                </Link>
              </>
            )}
          </Alert>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Full name" htmlFor="fullName" error={errors.fullName} required className="sm:col-span-2">
            <Input
              id="fullName"
              leftIcon={UserRound}
              autoComplete="name"
              value={values.fullName}
              onChange={update('fullName')}
              error={errors.fullName}
              aria-describedby="fullName-message"
            />
          </FormField>

          <FormField label="Register number" htmlFor="registerNumber" error={errors.registerNumber} required>
            <Input
              id="registerNumber"
              leftIcon={IdCard}
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="e.g. 23MEC1003"
              value={values.registerNumber}
              onChange={update('registerNumber')}
              error={errors.registerNumber}
              aria-describedby="registerNumber-message"
            />
          </FormField>

          <FormField label="Mobile number" htmlFor="mobile" error={errors.mobile} required>
            <Input
              id="mobile"
              type="tel"
              inputMode="tel"
              leftIcon={Phone}
              autoComplete="tel"
              placeholder="10-digit mobile"
              value={values.mobile}
              onChange={update('mobile')}
              error={errors.mobile}
              aria-describedby="mobile-message"
            />
          </FormField>

          <FormField
            label="College email"
            htmlFor="email"
            error={errors.email}
            hint="The email address on your college record — we'll send your verification code there."
            required
            className="sm:col-span-2"
          >
            <Input
              id="email"
              type="email"
              inputMode="email"
              leftIcon={Mail}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={values.email}
              onChange={update('email')}
              error={errors.email}
              aria-describedby="email-message"
            />
          </FormField>

          <FormField label="Department" htmlFor="department" error={errors.department} required>
            <Select
              id="department"
              placeholder="Select department"
              options={departments.map((department) => ({ value: department, label: department }))}
              value={values.department}
              onChange={update('department')}
              error={errors.department}
              aria-describedby="department-message"
            />
          </FormField>

          <FormField label="Academic year" htmlFor="academicYear" error={errors.academicYear} required>
            <Select
              id="academicYear"
              placeholder="Select year"
              options={YEARS}
              value={values.academicYear}
              onChange={update('academicYear')}
              error={errors.academicYear}
              aria-describedby="academicYear-message"
            />
          </FormField>

          <FormField label="Password" htmlFor="password" error={errors.password} required>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              value={values.password}
              onChange={update('password')}
              error={errors.password}
              aria-describedby="password-message password-rules"
            />
          </FormField>

          <FormField label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword} required>
            <PasswordInput
              id="confirmPassword"
              autoComplete="new-password"
              value={values.confirmPassword}
              onChange={update('confirmPassword')}
              error={errors.confirmPassword}
              aria-describedby="confirmPassword-message"
            />
          </FormField>
        </div>
        <PasswordRequirements id="password-rules" value={values.password} />

        <Button type="submit" size="lg" fullWidth loading={submitting} rightIcon={ArrowRight}>
          Verify my details
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-brand-700 hover:text-brand-800">
          Sign in
        </Link>
      </p>
    </div>
  );
}
