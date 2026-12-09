import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import { useToast } from '@/hooks/useToast.js';
import { useOutpassPortal } from '../outpassMeta.js';

/** Approve (remarks optional) or reject (remarks required) one application. */
export default function DecisionDialog({ outpass, decision, onClose, onDone }) {
  const { api, stage } = useOutpassPortal();
  const toast = useToast();
  const approve = decision === 'approve';
  const who = `${outpass.student.name} (${outpass.student.registerNumber})`;
  return (
    <ReasonDialog
      open
      onClose={onClose}
      tone={approve ? 'primary' : 'danger'}
      title={approve ? (stage.next ? `Approve and forward to the ${stage.next}?` : 'Give final approval?') : 'Reject this application?'}
      description={
        approve
          ? stage.next
            ? `${who}, ${outpass.outpassNumber}. The ${stage.next} reviews it next.`
            : `${who}, ${outpass.outpassNumber}. This is the final approval. Check the student, hostel and room details first; the student is then notified and can generate the outpass.`
          : `${who}, ${outpass.outpassNumber}. This ends the application. The student sees your remarks.`
      }
      label={approve ? 'Remarks (optional)' : 'Reason for the rejection'}
      placeholder={approve ? 'Shown to the student and the later approvers' : 'Tell the student why'}
      confirmLabel={approve ? (stage.next ? `Approve & Forward to ${stage.next}` : 'Final Approve') : 'Reject Application'}
      required={!approve}
      fieldName="remarks"
      onSubmit={async (remarks) => {
        const { data, message } = await api[decision](outpass.id, remarks);
        toast.success(message);
        onDone(data);
      }}
    />
  );
}
