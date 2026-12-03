import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { registrationApi } from '@/api/registration.api.js';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { firstName } from '@/utils/format.js';
import InvalidQr from '../components/InvalidQr.jsx';
import RegistrationForm from '../components/RegistrationForm.jsx';
import RoomPicker from '../components/RoomPicker.jsx';
import SignedInNotice from '../components/SignedInNotice.jsx';
import VerifyCodeStep from '../components/VerifyCodeStep.jsx';
import { EMPTY_FORM } from '../emptyForm.js';
import { roomSummaryFor } from '../roomChoice.js';

/**
 * Landing page for a hostel's QR code (/register/h/:token): the student picks
 * their floor and room, then registers (or, if signed in without a room, links it).
 */
export default function HostelQrRegisterPage() {
  useDocumentTitle('Student registration');
  const { token } = useParams();
  const { status, user, establishSession } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const qr = useAsync((signal) => registrationApi.resolveHostelQr(token, { signal }), [token]);

  const [choice, setChoice] = useState(null);
  const [step, setStep] = useState('room');
  const [values, setValues] = useState(EMPTY_FORM);
  const [verification, setVerification] = useState(null);

  if (status === 'loading' || qr.loading) return <PageLoader label="Reading the hostel's QR code…" />;
  if (qr.error) return <InvalidQr error={qr.error} onRetry={qr.reload} />;

  const { hostel, blocks, departments } = qr.data;
  const room = choice ? roomSummaryFor(hostel, blocks, choice) : null;
  const placement = choice ? { hostelQrToken: token, blockCode: choice.blockCode, roomNumber: choice.roomNumber } : null;
  const changeRoom = () => setStep('room');

  if (status === 'authenticated') {
    const needsRoom = user.role === 'student' && !user.student?.room;
    if (needsRoom && (!room || step === 'room')) {
      return (
        <RoomPicker
          hostel={hostel}
          blocks={blocks}
          initial={choice}
          title="Choose your room"
          description={`Hi ${firstName(user.fullName)}, your account doesn't have a room yet. Choose your floor and room to link it.`}
          onPick={(picked) => {
            setChoice(picked);
            setStep('details');
          }}
        />
      );
    }
    return <SignedInNotice user={user} room={room} hostel={hostel} placement={placement} onChangeRoom={changeRoom} />;
  }

  if (step === 'verify' && verification) {
    return (
      <VerifyCodeStep
        stepLabel="Step 3 of 3"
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

  if (step === 'details' && room) {
    return (
      <RegistrationForm
        stepLabel="Step 2 of 3"
        placement={placement}
        room={room}
        departments={departments}
        values={values}
        onValuesChange={setValues}
        onChangeRoom={changeRoom}
        onStarted={(started) => {
          setVerification(started);
          setStep('verify');
        }}
      />
    );
  }

  return (
    <RoomPicker
      hostel={hostel}
      blocks={blocks}
      initial={choice}
      eyebrow="Step 1 of 3"
      title="Choose your room"
      description="Pick your floor number and room. Next, you'll enter your details to create your student account."
      onPick={(picked) => {
        setChoice(picked);
        setStep('details');
      }}
    />
  );
}
