import { useState } from 'react';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import Alert from './Alert.jsx';
import Button from './Button.jsx';
import FormField from './FormField.jsx';
import Modal from './Modal.jsx';
import Textarea from './Textarea.jsx';

/**
 * A dialog that collects a reason or note and submits it.
 * `onSubmit(text)` should return a promise; field errors from the API are shown inline.
 */
export default function ReasonDialog({
  open,
  onClose,
  onSubmit,
  title,
  description,
  label = 'Reason',
  placeholder,
  confirmLabel = 'Confirm',
  tone = 'primary',
  required = true,
  minLength = 5,
  fieldName = 'reason',
  children,
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const close = () => {
    if (submitting) return;
    setText('');
    setError('');
    setFormError('');
    onClose();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const value = text.trim();
    if (required && value.length < minLength) {
      setError(`Please write at least ${minLength} characters`);
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      await onSubmit(value || null);
      setText('');
      setSubmitting(false);
      onClose();
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields[fieldName]) setError(fields[fieldName]);
      else setFormError(getErrorMessage(err));
      setSubmitting(false);
    }
  };

  const formId = `reason-form-${fieldName}`;
  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant={tone === 'danger' ? 'danger' : tone === 'success' ? 'success' : 'primary'} loading={submitting}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="space-y-4 pb-2">
        {formError && <Alert tone="error">{formError}</Alert>}
        {children}
        <FormField label={required ? label : `${label} (optional)`} htmlFor={`${formId}-text`} error={error}>
          <Textarea
            id={`${formId}-text`}
            rows={3}
            maxLength={1000}
            autoFocus
            placeholder={placeholder}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setError('');
            }}
            error={error}
          />
        </FormField>
      </form>
    </Modal>
  );
}
