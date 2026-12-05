import { Lock, QrCode } from 'lucide-react';

/**
 * The room the student is registering into. From a room QR code it is shown
 * read-only; when it was chosen after scanning the hostel's code, `onChange`
 * lets the student go back and pick again.
 */
export default function RoomSummaryCard({ room, showOccupancy = false, onChange }) {
  return (
    <div className="rounded-2xl border border-brand-100 bg-brand-25 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-brand-700">
          <QrCode className="size-3.5" aria-hidden="true" />
          {onChange ? 'Your room' : 'From your room’s QR code'}
        </p>
        {onChange ? (
          <button type="button" onClick={onChange} className="text-sm font-semibold text-brand-700 hover:text-brand-800">
            Change
          </button>
        ) : (
          <span className="flex items-center gap-1 text-xs font-medium text-slate-500" title="Taken from the QR code; can't be changed here">
            <Lock className="size-3.5" aria-hidden="true" />
            Locked
          </span>
        )}
      </div>
      <p className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900">Room {room.roomNumber}</p>
      <p className="mt-0.5 text-sm text-slate-600">
        {room.hostel.name} · {room.block.name} · Floor {room.floor.number}
        {room.floor.label && room.floor.label !== `Floor ${room.floor.number}` ? ` (${room.floor.label})` : ''}
      </p>
      {showOccupancy && room.capacity !== undefined && (
        <p className="mt-2 text-xs text-slate-500">
          {room.occupied} of {room.capacity} beds taken
        </p>
      )}
    </div>
  );
}
