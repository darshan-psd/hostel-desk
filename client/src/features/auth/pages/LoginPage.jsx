import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, QrCode, UserRound } from 'lucide-react';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PasswordInput from '@/components/ui/PasswordInput.jsx';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { getErrorCode, getErrorMessage, getFieldErrors } from '@/utils/errors.js';

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const { login } = useAuth();
  const [values, setValues] = useState({ identifier: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const next = {};
    if (!values.identifier.trim()) next.identifier = 'Enter your email, register number or staff ID';
    if (!values.password) next.password = 'Enter your password';
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    try {
      // On success the auth state changes and GuestRoute redirects to the right portal.
      await login(values.identifier.trim(), values.password);
    } catch (error) {
      setErrors(getFieldErrors(error));
      setFormError({ code: getErrorCode(error), message: getErrorMessage(error) });
      setValues((current) => ({ ...current, password: '' }));
      setSubmitting(false);
    }
  };

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">Welcome back</h1>
      <p className="mt-2 text-[15px] text-slate-500">Sign in to DSU Help Desk to report and track hostel maintenance issues.</p>

      <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
        {formError && (
          <Alert tone={formError.code === 'ACCOUNT_LOCKED' ? 'warning' : 'error'}>
            {formError.message}
            {formError.code === 'ACCOUNT_LOCKED' && (
              <>
                {' '}
                <Link to="/forgot-password" className="font-semibold underline underline-offset-2">
                  Reset password
                </Link>
              </>
            )}
          </Alert>
        )}

        <FormField
          label="Email, register number or staff ID"
          htmlFor="identifier"
          error={errors.identifier}
        >
          <Input
            id="identifier"
            name="identifier"
            leftIcon={UserRound}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            placeholder="e.g. 22CSE1001 or you@college.edu"
            value={values.identifier}
            onChange={update('identifier')}
            error={errors.identifier}
            aria-describedby="identifier-message"
          />
        </FormField>

        <FormField
          label="Password"
          htmlFor="password"
          error={errors.password}
          labelAction={
            <Link to="/forgot-password" className="text-sm font-semibold text-brand-700 hover:text-brand-800">
              Forgot password?
            </Link>
          }
        >
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={values.password}
            onChange={update('password')}
            error={errors.password}
            aria-describedby="password-message"
          />
        </FormField>

        <Button type="submit" size="lg" fullWidth loading={submitting} rightIcon={ArrowRight}>
          Sign in
        </Button>
      </form>

      <div className="mt-8 flex gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-brand-600 shadow-xs ring-1 ring-slate-200">
          <QrCode className="size-5" aria-hidden="true" />
        </span>
        <p className="text-sm leading-relaxed text-slate-600">
          <span className="font-semibold text-slate-800">New to the hostel?</span> Scan your hostel&apos;s QR code and choose your
          floor and room to create your student account. Staff accounts are created by the hostel office.
        </p>
      </div>
    </div>
  );
}
