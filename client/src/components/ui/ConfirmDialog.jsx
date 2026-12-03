import { useRef } from 'react';
import { CircleHelp, TriangleAlert } from 'lucide-react';
import { cn } from '@/utils/cn.js';
import Button from './Button.jsx';
import Modal from './Modal.jsx';

const TONES = {
  danger: { icon: TriangleAlert, ring: 'bg-red-50 text-red-600', button: 'danger' },
  primary: { icon: CircleHelp, ring: 'bg-brand-50 text-brand-600', button: 'primary' },
};

/**
 * Confirmation step for consequential actions. While `loading` the dialog
 * can't be dismissed, so an in-flight action is never orphaned.
 */
export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  loading = false,
  children,
}) {
  const cancelRef = useRef(null);
  const config = TONES[tone] ?? TONES.danger;
  const Icon = config.icon;
  const close = () => {
    if (!loading) onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="sm"
      title={title}
      description={message}
      hideCloseButton
      closeOnBackdrop={!loading}
      initialFocusRef={cancelRef}
      icon={
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-full', config.ring)}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
      }
      footer={
        <>
          <Button ref={cancelRef} variant="secondary" onClick={close} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={config.button} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
