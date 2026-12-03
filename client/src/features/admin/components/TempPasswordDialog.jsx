import { KeyRound } from 'lucide-react';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import CopyButton from '@/components/ui/CopyButton.jsx';
import Modal from '@/components/ui/Modal.jsx';

/** Shows a temporary password exactly once. */
export default function TempPasswordDialog({ open, onClose, name, loginId, password }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Temporary password"
      description={`Share these sign-in details with ${name} privately. They must choose a new password when they first sign in.`}
      icon={
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600">
          <KeyRound className="size-5" aria-hidden="true" />
        </span>
      }
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-3 pb-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Sign in with</p>
          <p className="font-mono font-semibold text-slate-900">{loginId}</p>
          <p className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-400">Temporary password</p>
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-lg font-bold tracking-wider text-slate-900">{password}</p>
            <CopyButton text={password} />
          </div>
        </div>
        <Alert tone="warning">This password won&apos;t be shown again. If it&apos;s lost, reset it from the staff profile.</Alert>
      </div>
    </Modal>
  );
}
