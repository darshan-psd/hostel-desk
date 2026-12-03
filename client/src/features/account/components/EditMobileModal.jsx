import { useState } from 'react';
import { Phone } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import { useAuth } from '@/hooks/useAuth.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

/** Students keep their own mobile number up to date; identity details come from college records. */
export default function EditMobileModal({ open, onClose, currentMobile }) {
  const { setUser } = useAuth();
  const toast = useToast();
  const [mobile, setMobile] = useState(currentMobile ?? '');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const close = () => {
    if (saving) return;
    setMobile(currentMobile ?? '');
    setError('');
    setFormError('');
    onClose();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');
    if (!/^\+?[0-9]{10,15}$/.test(mobile.replace(/[\s-]/g, ''))) {
      setError('Enter a valid mobile number (10–15 digits)');
      return;
    }
    setSaving(true);
    try {
      const user = await studentApi.updateProfile({ mobile: mobile.trim() });
      setUser(user);
      toast.success('Mobile number updated.');
      setSaving(false);
      onClose();
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields.mobile) setError(fields.mobile);
      else setFormError(getErrorMessage(err));
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="sm"
      title="Update mobile number"
      description="The hostel office and maintenance staff may use this to reach you about a complaint."
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-mobile-form" loading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="edit-mobile-form" onSubmit={handleSubmit} noValidate className="space-y-4 pb-2">
        {formError && <Alert tone="error">{formError}</Alert>}
        <FormField label="Mobile number" htmlFor="mobile" error={error}>
          <Input
            id="mobile"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            leftIcon={Phone}
            value={mobile}
            onChange={(event) => {
              setMobile(event.target.value);
              setError('');
            }}
            error={error}
            aria-describedby="mobile-message"
          />
        </FormField>
      </form>
    </Modal>
  );
}
