import { useState } from 'react';
import { studentApi } from '@/api/student.api.js';
import ImageUploader from '@/components/complaints/ImageUploader.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

/**
 * Reopen a resolved complaint with a reason and optional photos. The complaint
 * keeps its token; the reopen is recorded as a new cycle in its history.
 */
export default function ReopenDialog({ open, complaint, onClose, onReopened }) {
  const options = useAsync((signal) => studentApi.complaintOptions({ signal }), []);
  const uploads = options.data?.uploads;
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [progress, setProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (reason.trim().length < 5) {
      setErrors({ reason: 'Tell us what is still wrong (at least 5 characters)' });
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      const updated = await studentApi.reopen(complaint.id, reason.trim(), photos.map((item) => item.file), setProgress);
      onReopened(updated);
    } catch (error) {
      const fields = getFieldErrors(error);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(getErrorMessage(error));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      size="lg"
      title="Reopen this complaint?"
      description={`It keeps the same token (${complaint.ticketId}). The hostel office reviews it and may send someone again.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="reopen-form" loading={submitting}>
            {submitting && photos.length && progress < 100 ? `Uploading ${progress}%…` : 'Reopen complaint'}
          </Button>
        </>
      }
    >
      <form id="reopen-form" onSubmit={submit} noValidate className="space-y-4 pb-2">
        {formError && <Alert tone="error">{formError}</Alert>}
        <FormField label="What's still not fixed?" htmlFor="reopen-reason" required error={errors.reason}>
          <Textarea
            id="reopen-reason"
            rows={4}
            maxLength={1000}
            showCount
            value={reason}
            placeholder="e.g. The fan stopped working again the next day."
            onChange={(event) => {
              setReason(event.target.value);
              setErrors((current) => ({ ...current, reason: undefined }));
            }}
            error={errors.reason}
            aria-describedby="reopen-reason-message"
          />
        </FormField>
        {uploads && uploads.maxImages > 0 && (
          <FormField label="Photos (optional)" error={errors.images} hint="Show what is still wrong.">
            <ImageUploader
              id="reopen-images"
              items={photos}
              onChange={setPhotos}
              maxFiles={uploads.maxImages}
              maxSizeMb={uploads.maxSizeMb}
              allowedTypes={uploads.allowedTypes}
              error={errors.images}
              disabled={submitting}
            />
          </FormField>
        )}
      </form>
    </Modal>
  );
}
