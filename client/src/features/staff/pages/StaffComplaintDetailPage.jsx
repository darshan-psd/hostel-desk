import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, CircleCheckBig, FileSearch, Hammer, History, ImagePlus, MessageSquare, ThumbsUp } from 'lucide-react';
import { staffApi } from '@/api/staff.api.js';
import AssignmentCard from '@/components/complaints/AssignmentCard.jsx';
import ComplaintDetailsCard from '@/components/complaints/ComplaintDetailsCard.jsx';
import ComplaintHeader from '@/components/complaints/ComplaintHeader.jsx';
import ComplaintTimeline from '@/components/complaints/ComplaintTimeline.jsx';
import ImageUploader from '@/components/complaints/ImageUploader.jsx';
import RemarksList from '@/components/complaints/RemarksList.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Modal from '@/components/ui/Modal.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

const UPLOAD_RULES = { maxSizeMb: 5, allowedTypes: ['image/jpeg', 'image/png', 'image/webp'] };

function CompleteDialog({ open, onClose, complaint, onDone }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const remaining = Math.max(0, 5 - complaint.images.completion.length);

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await staffApi.complete(complaint.id, { note: note.trim() || null }, photos.map((item) => item.file));
      toast.success('Marked as completed. The hostel office will review your work.');
      onDone(updated);
    } catch (err) {
      const fields = getFieldErrors(err);
      setError(fields.images ?? fields.note ?? getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title="Mark work as completed?"
      description="The hostel office will review your work before the complaint is closed. Add a note and photos of the finished job."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="success" leftIcon={CircleCheckBig} onClick={submit} loading={saving}>
            Mark completed
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        {error && <Alert tone="error">{error}</Alert>}
        <FormField label="What did you do? (optional)" htmlFor="complete-note">
          <Textarea id="complete-note" rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Replaced the capacitor and tested all speeds." />
        </FormField>
        {remaining > 0 && (
          <FormField label="Completion photos (optional)">
            <ImageUploader items={photos} onChange={setPhotos} maxFiles={remaining} {...UPLOAD_RULES} disabled={saving} id="complete-photos" />
          </FormField>
        )}
      </div>
    </Modal>
  );
}

export default function StaffComplaintDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const { data, loading, error, reload } = useAsync((signal) => staffApi.getComplaint(id, { signal }), [id]);
  const [complaint, setComplaint] = useState(null);
  const [busy, setBusy] = useState('');
  const [remark, setRemark] = useState('');
  const [remarkError, setRemarkError] = useState('');
  const [photos, setPhotos] = useState([]);
  const [photoError, setPhotoError] = useState('');
  const [completing, setCompleting] = useState(false);
  const current = complaint?.id === Number(id) ? complaint : data;
  useDocumentTitle(current ? current.ticketId : 'Complaint');

  if (loading && !current) return <PageLoader label="Loading complaint…" />;
  if (error && !current) {
    return (
      <Card>
        {error.response?.status === 404 ? (
          <EmptyState icon={FileSearch} title="Complaint not available" description="It isn't assigned to you, or it has been reassigned." action={<Button to="/staff">Back to dashboard</Button>} />
        ) : (
          <ErrorState onRetry={reload} />
        )}
      </Card>
    );
  }

  const can = (action) => current.actions.includes(action);
  const run = async (name, call, message) => {
    setBusy(name);
    try {
      setComplaint(await call());
      toast.success(message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const submitRemark = async (event) => {
    event.preventDefault();
    if (!remark.trim()) {
      setRemarkError('Write a remark first');
      return;
    }
    setBusy('remark');
    try {
      setComplaint(await staffApi.addRemark(current.id, remark.trim()));
      setRemark('');
      toast.success('Remark added.');
    } catch (err) {
      setRemarkError(getFieldErrors(err).body ?? getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const uploadPhotos = async () => {
    setBusy('photos');
    setPhotoError('');
    try {
      setComplaint(await staffApi.uploadPhotos(current.id, photos.map((item) => item.file)));
      setPhotos([]);
      toast.success('Photos uploaded.');
    } catch (err) {
      setPhotoError(getFieldErrors(err).images ?? getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const primary = can('accept') ? (
    <Button leftIcon={ThumbsUp} loading={busy === 'accept'} onClick={() => run('accept', () => staffApi.accept(current.id), 'Complaint accepted. The student has been notified.')}>
      Accept complaint
    </Button>
  ) : can('start') ? (
    <Button leftIcon={Hammer} loading={busy === 'start'} onClick={() => run('start', () => staffApi.start(current.id), 'Work started.')}>
      Start work
    </Button>
  ) : can('complete') ? (
    <Button variant="success" leftIcon={CircleCheckBig} onClick={() => setCompleting(true)}>
      Mark completed
    </Button>
  ) : null;

  const remainingPhotos = Math.max(0, 5 - current.images.completion.length);

  return (
    <>
      <Button to="/staff/assigned" variant="ghost" size="sm" leftIcon={ArrowLeft} className="-ml-3 mb-3">
        My complaints
      </Button>
      <ComplaintHeader complaint={current} actions={primary} />

      {current.status === 'admin_review' && (
        <Alert tone="info" className="mb-6" title="Waiting for the hostel office">
          You marked this complete. An admin will review it; you'll be notified if anything else is needed.
        </Alert>
      )}
      {!current.actions.length && !['admin_review'].includes(current.status) && (
        <Alert tone="info" className="mb-6">
          This complaint is read-only for you now.
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <ComplaintDetailsCard complaint={current} showStudent />

          {can('upload') && remainingPhotos > 0 && (
            <Card>
              <CardHeader title="Completion photos" description="Photos of the finished work help the hostel office approve it faster." icon={ImagePlus} />
              <CardBody className="space-y-4">
                <ImageUploader items={photos} onChange={setPhotos} maxFiles={remainingPhotos} {...UPLOAD_RULES} error={photoError} disabled={busy === 'photos'} id="progress-photos" />
                {photos.length > 0 && (
                  <Button leftIcon={ImagePlus} onClick={uploadPhotos} loading={busy === 'photos'}>
                    Upload {photos.length} photo{photos.length > 1 ? 's' : ''}
                  </Button>
                )}
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader title="Remarks" description="Notes from the hostel office and your work updates (visible to the student)." icon={MessageSquare} />
            <CardBody className="space-y-5">
              <RemarksList remarks={current.remarks} />
              {can('remark') && (
                <form onSubmit={submitRemark} noValidate className="space-y-3 border-t border-slate-100 pt-5">
                  <FormField label="Add a work remark" htmlFor="staff-remark" error={remarkError}>
                    <Textarea
                      id="staff-remark"
                      rows={2}
                      maxLength={2000}
                      value={remark}
                      onChange={(event) => {
                        setRemark(event.target.value);
                        setRemarkError('');
                      }}
                      placeholder="e.g. Spare part ordered, will finish tomorrow."
                      error={remarkError}
                    />
                  </FormField>
                  <Button type="submit" variant="secondary" size="sm" loading={busy === 'remark'}>
                    Add remark
                  </Button>
                </form>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <AssignmentCard assignment={current.assignment} emptyText="This complaint is no longer assigned to you." />
          <Card>
            <CardHeader title="Status history" icon={History} />
            <CardBody>
              <ComplaintTimeline entries={current.timeline} />
            </CardBody>
          </Card>
        </div>
      </div>

      {completing && (
        <CompleteDialog
          open
          complaint={current}
          onClose={() => setCompleting(false)}
          onDone={(updated) => {
            setComplaint(updated);
            setCompleting(false);
          }}
        />
      )}
    </>
  );
}
