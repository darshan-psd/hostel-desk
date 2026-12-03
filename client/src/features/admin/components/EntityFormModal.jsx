import { useState } from 'react';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import Modal from '@/components/ui/Modal.jsx';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

/**
 * Generic create/edit dialog. `children` is a render function receiving
 * { values, set, errors } so each form only describes its fields.
 * `onSubmit(values)` returns a promise; API field errors map back to fields.
 */
export default function EntityFormModal({ open, onClose, title, description, initialValues, onSubmit, submitLabel = 'Save', size = 'md', validate, children }) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (field) => (eventOrValue) => {
    const value = eventOrValue?.target ? (eventOrValue.target.type === 'checkbox' ? eventOrValue.target.checked : eventOrValue.target.value) : eventOrValue;
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const found = validate?.(values) ?? {};
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await onSubmit(values);
    } catch (err) {
      const fields = getFieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(getErrorMessage(err));
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title={title}
      description={description}
      size={size}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="entity-form" loading={saving}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id="entity-form" onSubmit={submit} noValidate className="space-y-4 pb-2">
        {formError && <Alert tone="error">{formError}</Alert>}
        {children({ values, set, errors })}
      </form>
    </Modal>
  );
}
