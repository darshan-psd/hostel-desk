import { Link } from 'react-router-dom';
import { QrCode } from 'lucide-react';
import ErrorState from '@/components/ui/ErrorState.jsx';
import { getErrorCode } from '@/utils/errors.js';

/** Shown when a scanned QR code (hostel or room) can't be used. */
export default function InvalidQr({ error, onRetry }) {
  if (getErrorCode(error) === 'QR_INVALID' || error?.response?.status === 404 || error?.response?.status === 422) {
    return (
      <div className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-amber-50 text-amber-600">
          <QrCode className="size-7" aria-hidden="true" />
        </span>
        <h1 className="mt-6 text-2xl font-bold tracking-tight text-slate-900">This QR code isn&apos;t valid</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-500">
          It may have been replaced or the hostel may be out of service. Please ask the hostel office for the current code.
        </p>
        <p className="mt-6 text-sm text-slate-500">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-brand-700">
            Sign in
          </Link>
        </p>
      </div>
    );
  }
  return <ErrorState title="Couldn't read this QR code" message="Check your internet connection and try again." onRetry={onRetry} />;
}
