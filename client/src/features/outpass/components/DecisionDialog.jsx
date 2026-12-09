import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import { useToast } from '@/hooks/useToast.js';
import { approveLabel, useOutpassPortal } from '../outpassMeta.js';

/** Approve (remarks optional) or reject (remarks required) one application. */
export default function DecisionDialog({ outpass, decision, onClose, onDone }) {
  const { api } = useOutpassPortal();
  const emergency = outpass.status === 'PENDING_EMERGENCY_APPROVAL';
  const next = emergency ? 'Hostel Warden' : outpass.nextStage;
  const toast = useToast();
  const approve = decision === 'approve';
  const who = `${outpass.student.name} (${outpass.student.registerNumber})`;
  return (
    <ReasonDialog
      open
      onClose={onClose}
      tone={approve ? 'primary' : 'danger'}
      title={approve ? (emergency ? 'Authorize this emergency?' : next ? `Approve and forward to the ${next}?` : 'Give final approval?') : 'Reject this application?'}
      description={
        approve
          ? emergency
            ? `${who}, ${outpass.outpassNumber}. Every other stage is bypassed under your authorization and your remarks are recorded as the reason. The Hostel Warden gives the final approval.`
            : next
            ? `${who}, ${outpass.outpassNumber}. The ${next} reviews it next.`
            : `${who}, ${outpass.outpassNumber}. This is the final approval. Check the student, hostel and room details first; the student is then notified and can generate the outpass.`
          : `${who}, ${outpass.outpassNumber}. This ends the application. The student sees your remarks.`
      }
      label={approve ? (emergency ? 'Reason for the emergency authorization' : 'Remarks (optional)') : 'Reason for the rejection'}
      placeholder={approve ? 'Shown to the student and the later approvers' : 'Tell the student why'}
      confirmLabel={approve ? approveLabel(outpass) : 'Reject Application'}
      required={!approve || emergency}
      fieldName="remarks"
      onSubmit={async (remarks) => {
        const { data, message } = await api[decision](outpass.id, remarks);
        toast.success(message);
        onDone(data);
      }}
    />
  );
}
