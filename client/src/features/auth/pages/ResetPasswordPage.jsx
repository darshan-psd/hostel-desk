import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowLeft, CircleCheck, KeyRound } from 'lucide-react';
import { authApi } from '@/api/auth.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import PasswordInput from '@/components/ui/PasswordInput.jsx';
import PasswordRequirements from '@/features/account/components/PasswordRequirements.jsx';
import { passwordError } from '@/features/account/passwordRules.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { getErrorCode, getErrorMessage, getFieldErrors } from '@/utils/errors.js';

export default function ResetPasswordPage() {
  useDocumentTitle('Reset password');
  const location = useLocation();
  // The token travels in the URL fragment so it never reaches server logs.
  const token = useMemo(() => new URLSearchParams(location.hash.slice(1)).get('token'), [location.hash]);

  const [values, setValues] = useState({ newPassword: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const update = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError(null);
    const next = {};
    const policyError = passwordError(values.newPassword);
    if (policyError) next.newPassword = policyError;
    if (values.confirmPassword !== values.newPassword) next.confirmPassword = 'Passwords do not match';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    try {
      await authApi.resetPassword(token, values.newPassword);
      setDone(true);
    } catch (error) {
      const fields = getFieldErrors(error);
      setErrors(fields);
      if (!fields.newPassword) setFormError({ code: getErrorCode(error), message: getErrorMessage(error) });
    } finally {
      setSubmitting(false);
    }
  };

  if (!token) {
    return (
      <div className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-amber-50 text-amber-600">
          <KeyRound className="size-7" aria-hidden="true" />
        </span>
        <h1 className="mt-6 text-2xl font-bold tracking-tight text-slate-900">Reset link is incomplete</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-500">
          Open the link from your email again, or request a new one.
        </p>
        <Button to="/forgot-password" className="mt-8">
          Request a new link
        </Button>
      </div>
    );
  }

  if (done) {
    return (
      <div className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/50">
          <CircleCheck className="size-7" aria-hidden="true" />
        </span>
        <h1 className="mt-6 text-2xl font-bold tracking-tight text-slate-900">Password reset</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-500">
          Your password has been changed and you&apos;ve been signed out everywhere. Sign in with your new password.
        </p>
        <Button to="/login" size="lg" className="mt-8">
          Sign in
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">Choose a new password</h1>
      <p className="mt-2 text-[15px] text-slate-500">Make it something you haven&apos;t used for this account before.</p>

      <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
        {formError && (
          <Alert
            tone="error"
            action={
              formError.code === 'RESET_TOKEN_INVALID' ? (
                <Button to="/forgot-password" size="sm" variant="secondary">
                  Request a new link
                </Button>
              ) : null
            }
          >
            {formError.message}
          </Alert>
        )}

        <FormField label="New password" htmlFor="newPassword" error={errors.newPassword} required>
          <PasswordInput
            id="newPassword"
            autoComplete="new-password"
            autoFocus
            value={values.newPassword}
            onChange={update('newPassword')}
            error={errors.newPassword}
            aria-describedby="newPassword-message newPassword-rules"
          />
          <PasswordRequirements id="newPassword-rules" value={values.newPassword} />
        </FormField>

        <FormField label="Confirm new password" htmlFor="confirmPassword" error={errors.confirmPassword} required>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            value={values.confirmPassword}
            onChange={update('confirmPassword')}
            error={errors.confirmPassword}
            aria-describedby="confirmPassword-message"
          />
        </FormField>

        <Button type="submit" size="lg" fullWidth loading={submitting}>
          Reset password
        </Button>
      </form>

      <Button to="/login" variant="ghost" leftIcon={ArrowLeft} className="mt-6 -ml-3">
        Back to sign in
      </Button>
    </div>
  );
}
