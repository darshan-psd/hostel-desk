import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MailCheck, RefreshCw } from 'lucide-react';
import { registrationApi } from '@/api/registration.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import OtpInput from '@/components/ui/OtpInput.jsx';
import { useCountdown } from '@/hooks/useCountdown.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorCode, getErrorMessage, getFieldErrors } from '@/utils/errors.js';

const RESTART_CODES = ['VERIFICATION_EXPIRED'];
const RESEND_CODES = ['CODE_EXPIRED', 'TOO_MANY_ATTEMPTS'];
const SIGN_IN_CODES = ['ALREADY_REGISTERED', 'EMAIL_IN_USE'];

/** Step 2: enter the emailed code; on success the account is created and signed in. */
export default function VerifyCodeStep({ verification, password, onVerificationChange, onVerified, onBack, stepLabel = 'Step 2 of 2' }) {
  const toast = useToast();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const resendIn = useCountdown(verification.resendAvailableAt);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError(null);
    const digits = code.replace(/\s/g, '');
    if (digits.length !== 6) {
      setCodeError('Enter all 6 digits of the code');
      return;
    }
    setSubmitting(true);
    try {
      const session = await registrationApi.complete({ verificationId: verification.verificationId, code: digits, password });
      onVerified(session);
    } catch (error) {
      const fields = getFieldErrors(error);
      if (fields.code) setCodeError(fields.code);
      else setFormError({ code: getErrorCode(error), message: getErrorMessage(error) });
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setFormError(null);
    try {
      const next = await registrationApi.resend(verification.verificationId);
      onVerificationChange(next);
      setCode('');
      setCodeError('');
      toast.info(`A new code has been sent to ${next.destination}.`);
    } catch (error) {
      setFormError({ code: getErrorCode(error), message: getErrorMessage(error) });
    } finally {
      setResending(false);
    }
  };

  return (
    <div>
      <p className="text-sm font-semibold text-brand-600">{stepLabel}</p>
      <span className="mt-4 grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600">
        <MailCheck className="size-6" aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">Check your college email</h1>
      <p className="mt-2 text-[15px] text-slate-500">
        We sent a 6-digit code to <span className="font-semibold text-slate-800">{verification.destination}</span>. Enter it
        below to verify your identity and create your account.
      </p>

      {verification.devCode && (
        <Alert
          tone="info"
          title="Development mode"
          className="mt-6"
          action={
            <Button size="sm" variant="secondary" onClick={() => setCode(verification.devCode)}>
              Fill in the code
            </Button>
          }
        >
          Email delivery isn&apos;t configured yet, so the code is shown here:{' '}
          <span className="font-mono font-semibold tracking-widest">{verification.devCode}</span>
        </Alert>
      )}

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
        {formError && (
          <Alert tone="error">
            {formError.message}
            {RESTART_CODES.includes(formError.code) && (
              <>
                {' '}
                <button type="button" onClick={onBack} className="font-semibold underline underline-offset-2">
                  Start again
                </button>
              </>
            )}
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

        <div>
          <OtpInput
            value={code}
            onChange={(next) => {
              setCode(next);
              setCodeError('');
            }}
            error={codeError}
            autoFocus
            describedBy="otp-message"
          />
          {codeError && (
            <p id="otp-message" role="alert" className="mt-2 text-xs font-medium text-red-600">
              {codeError}
            </p>
          )}
        </div>

        <Button type="submit" size="lg" fullWidth loading={submitting}>
          Verify and create account
        </Button>
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm">
        <Button variant="ghost" size="sm" leftIcon={ArrowLeft} onClick={onBack} className="-ml-3">
          Change details
        </Button>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={RefreshCw}
          onClick={handleResend}
          loading={resending}
          disabled={resendIn > 0}
          className={RESEND_CODES.includes(formError?.code) && resendIn === 0 ? 'text-brand-700' : undefined}
        >
          {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
        </Button>
      </div>
    </div>
  );
}
