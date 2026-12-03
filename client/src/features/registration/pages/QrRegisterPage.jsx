import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { DoorClosed } from 'lucide-react';
import { registrationApi } from '@/api/registration.api.js';
import Button from '@/components/ui/Button.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { firstName } from '@/utils/format.js';
import InvalidQr from '../components/InvalidQr.jsx';
import RegistrationForm from '../components/RegistrationForm.jsx';
import RoomSummaryCard from '../components/RoomSummaryCard.jsx';
import SignedInNotice from '../components/SignedInNotice.jsx';
import VerifyCodeStep from '../components/VerifyCodeStep.jsx';
import { EMPTY_FORM } from '../emptyForm.js';

/**
 * Landing page for a room's QR code (/register/r/:token).
 * Students only need it once: to register (or to link a room to an existing account).
 */
export default function QrRegisterPage() {
  useDocumentTitle('Student registration');
  const { token } = useParams();
  const { status, user, establishSession } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const qr = useAsync((signal) => registrationApi.resolveQr(token, { signal }), [token]);

  const [step, setStep] = useState('details');
  const [values, setValues] = useState(EMPTY_FORM);
  const [verification, setVerification] = useState(null);

  if (status === 'loading' || qr.loading) return <PageLoader label="Reading your room's QR code…" />;
  if (qr.error) return <InvalidQr error={qr.error} onRetry={qr.reload} />;

  const { room, departments } = qr.data;

  if (status === 'authenticated') return <SignedInNotice user={user} room={room} placement={{ qrToken: token }} />;

  if (room.isFull && step === 'details') {
    return (
      <div>
        <span className="grid size-12 place-items-center rounded-2xl bg-amber-50 text-amber-600">
          <DoorClosed className="size-6" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">This room is full</h1>
        <p className="mt-2 text-[15px] text-slate-500">
          All beds in this room are already assigned. If you&apos;ve been allotted this room, please contact the hostel office.
        </p>
        <div className="mt-6">
          <RoomSummaryCard room={room} showOccupancy />
        </div>
        <Button to="/login" variant="secondary" className="mt-6">
          I already have an account
        </Button>
      </div>
    );
  }

  if (step === 'verify' && verification) {
    return (
      <VerifyCodeStep
        verification={verification}
        password={values.password}
        onVerificationChange={setVerification}
        onBack={() => setStep('details')}
        onVerified={(session) => {
          const created = establishSession(session);
          toast.success(`Welcome, ${firstName(created.fullName)}! Your account is ready.`);
          navigate('/student', { replace: true });
        }}
      />
    );
  }

  return (
    <RegistrationForm
      placement={{ qrToken: token }}
      room={room}
      departments={departments}
      values={values}
      onValuesChange={setValues}
      onStarted={(started) => {
        setVerification(started);
        setStep('verify');
      }}
    />
  );
}
