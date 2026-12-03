import { useState } from 'react';
import { ArrowLeft, MailCheck, UserRound } from 'lucide-react';
import { authApi } from '@/api/auth.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

export default function ForgotPasswordPage() {
  useDocumentTitle('Forgot password');
  const [identifier, setIdentifier] = useState('');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentMessage, setSentMessage] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');
    if (!identifier.trim()) {
      setError('Enter your email, register number or staff ID');
      return;
    }
    setSubmitting(true);
    try {
      const response = await authApi.forgotPassword(identifier.trim());
      setSentMessage(response.message);
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields.identifier) setError(fields.identifier);
      else setFormError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (sentMessage) {
    return (
      <div className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/50">
          <MailCheck className="size-7" aria-hidden="true" />
        </span>
        <h1 className="mt-6 text-2xl font-bold tracking-tight text-slate-900">Check your email</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-500">{sentMessage}</p>
        <p className="mt-2 text-sm text-slate-500">The link expires in 30 minutes. Check your spam folder if it doesn&apos;t arrive.</p>
        <Button to="/login" variant="secondary" leftIcon={ArrowLeft} className="mt-8">
          Back to sign in
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">Forgot your password?</h1>
      <p className="mt-2 text-[15px] text-slate-500">
        Enter the email, register number or staff ID on your account and we&apos;ll email you a link to reset it.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
        {formError && <Alert tone="error">{formError}</Alert>}
        <FormField label="Email, register number or staff ID" htmlFor="identifier" error={error}>
          <Input
            id="identifier"
            leftIcon={UserRound}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={identifier}
            onChange={(event) => {
              setIdentifier(event.target.value);
              setError('');
            }}
            error={error}
            aria-describedby="identifier-message"
          />
        </FormField>
        <Button type="submit" size="lg" fullWidth loading={submitting}>
          Send reset link
        </Button>
      </form>

      <Button to="/login" variant="ghost" leftIcon={ArrowLeft} className="mt-6 -ml-3">
        Back to sign in
      </Button>
    </div>
  );
}
