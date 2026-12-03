import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, DoorOpen, Link2, UserRound } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { getPostLoginPath, ROLE_META } from '@/constants/roles.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import RoomSummaryCard from './RoomSummaryCard.jsx';

function HostelSummaryCard({ hostel }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-brand-100 bg-brand-25 p-4 sm:p-5">
      <span className="grid size-10 place-items-center rounded-xl bg-white text-brand-600">
        <Building2 className="size-5" aria-hidden="true" />
      </span>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Hostel QR code</p>
        <p className="text-lg font-bold tracking-tight text-slate-900">{hostel.name}</p>
      </div>
    </div>
  );
}

/**
 * Someone scanned a QR code while already signed in.
 * Students without a room can link one ("room identification"); everyone else
 * is pointed back to their portal.
 *
 * `room` is the room behind a room code, or the one chosen after scanning the
 * hostel's code (null until chosen). `placement` is what the link API needs.
 */
export default function SignedInNotice({ user, room, hostel, placement, onChangeRoom }) {
  const { setUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState('');
  const home = getPostLoginPath(user);
  const scannedHostel = room?.hostel ?? hostel;
  const summary = room ? <RoomSummaryCard room={room} showOccupancy onChange={onChangeRoom} /> : <HostelSummaryCard hostel={scannedHostel} />;

  if (user.role !== 'student') {
    return (
      <div>
        <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-600">
          <UserRound className="size-6" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">QR registration is for students</h1>
        <p className="mt-2 text-[15px] text-slate-500">
          You&apos;re signed in to the {ROLE_META[user.role]?.portal}. Students scan this code to create their account.
        </p>
        <div className="mt-6">{summary}</div>
        <Button to={home} size="lg" rightIcon={ArrowRight} className="mt-6">
          Go to my dashboard
        </Button>
      </div>
    );
  }

  const current = user.student?.room;
  if (current) {
    const where = `Room ${current.roomNumber}, ${current.block.name}, ${current.hostel.name}`;
    const otherPlace = room
      ? !(current.roomNumber === room.roomNumber && current.block.code === room.block.code && current.hostel.code === room.hostel.code)
      : current.hostel.code !== scannedHostel.code;
    return (
      <div>
        <span className="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
          <DoorOpen className="size-6" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">You&apos;re already registered</h1>
        <p className="mt-2 text-[15px] text-slate-500">
          You don&apos;t need to scan the QR code again. Just sign in whenever you want to raise or track a complaint.
        </p>
        {otherPlace && (
          <Alert tone="info" className="mt-6">
            This code is for {room ? `Room ${room.roomNumber}, ${room.block.name}, ${room.hostel.name}` : scannedHostel.name}. Your account
            is linked to {where}. Room changes are handled by the hostel office.
          </Alert>
        )}
        <Button to={home} size="lg" rightIcon={ArrowRight} className="mt-6">
          Go to my dashboard
        </Button>
      </div>
    );
  }

  const handleLink = async () => {
    setLinking(true);
    setError('');
    try {
      const updated = await studentApi.linkRoom(placement);
      setUser(updated);
      toast.success(`Room ${room.roomNumber} is now linked to your account.`);
      navigate(home, { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
      setLinking(false);
    }
  };

  return (
    <div>
      <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600">
        <Link2 className="size-6" aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">Link this room to your account?</h1>
      <p className="mt-2 text-[15px] text-slate-500">
        Hi {user.fullName}, your account doesn&apos;t have a room yet. Linking this one lets you raise complaints for it.
      </p>
      <div className="mt-6">{summary}</div>
      {error && (
        <Alert tone="error" className="mt-5">
          {error}
        </Alert>
      )}
      {room.isFull ? (
        <Alert tone="warning" className="mt-6">
          This room is already at full capacity. Please contact the hostel office.
        </Alert>
      ) : (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button size="lg" onClick={handleLink} loading={linking} leftIcon={Link2}>
            Link Room {room.roomNumber}
          </Button>
          <Button size="lg" variant="secondary" to={home}>
            Not now
          </Button>
        </div>
      )}
    </div>
  );
}
