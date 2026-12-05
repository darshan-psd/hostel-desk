import { useState } from 'react';
import { authApi } from '@/api/auth.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import PasswordInput from '@/components/ui/PasswordInput.jsx';
import { useAuth } from '@/hooks/useAuth.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import { passwordError } from '../passwordRules.js';
import PasswordRequirements from './PasswordRequirements.jsx';

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

export default function ChangePasswordForm({ submitLabel = 'Update password', currentPasswordLabel = 'Current password', onSuccess }) {
  const { setUser } = useAuth();
  const toast = useToast();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const update = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const validate = () => {
    const next = {};
    if (!values.currentPassword) next.currentPassword = 'Enter your current password';
    const policyError = passwordError(values.newPassword);
    if (policyError) next.newPassword = policyError;
    else if (values.newPassword === values.currentPassword) next.newPassword = 'Choose a password different from your current one';
    if (!values.confirmPassword) next.confirmPassword = 'Re-enter the new password';
    else if (values.confirmPassword !== values.newPassword) next.confirmPassword = 'Passwords do not match';
    return next;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    try {
      const user = await authApi.changePassword(values.currentPassword, values.newPassword);
      setValues(EMPTY);
      toast.success('Password updated. Any other devices have been signed out.');
      setUser(user);
      onSuccess?.(user);
    } catch (error) {
      const fields = getFieldErrors(error);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {formError && <Alert tone="error">{formError}</Alert>}

      <FormField label={currentPasswordLabel} htmlFor="currentPassword" error={errors.currentPassword} required>
        <PasswordInput
          id="currentPassword"
          autoComplete="current-password"
          value={values.currentPassword}
          onChange={update('currentPassword')}
          error={errors.currentPassword}
          aria-describedby="currentPassword-message"
        />
      </FormField>

      <FormField label="New password" htmlFor="newPassword" error={errors.newPassword} required>
        <PasswordInput
          id="newPassword"
          autoComplete="new-password"
          value={values.newPassword}
          onChange={update('newPassword')}
          error={errors.newPassword}
          aria-describedby="newPassword-message newPassword-rules"
        />
        <PasswordRequirements id="newPassword-rules" value={values.newPassword} />
      </FormField>

      <FormField label="Confirm new password" htmlFor="confirmPassword" error={errors.confirmPassword} required>
        <PasswordInput
          id="confirmPassword"
          autoComplete="new-password"
          value={values.confirmPassword}
          onChange={update('confirmPassword')}
          error={errors.confirmPassword}
          aria-describedby="confirmPassword-message"
        />
      </FormField>

      <Button type="submit" loading={submitting} fullWidth>
        {submitLabel}
      </Button>
    </form>
  );
}
