import { useState } from 'react';
import { studentApi } from '@/api/student.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import StarRating from '@/components/ui/StarRating.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

/** Rate the maintenance service for a resolved complaint (can be updated later). */
export default function FeedbackForm({ complaintId, existing, onSaved, submitLabel }) {
  const toast = useToast();
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [comments, setComments] = useState(existing?.comments ?? '');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!rating) {
      setErrors({ rating: 'Choose a rating from 1 to 5 stars' });
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const complaint = await studentApi.submitFeedback(complaintId, { rating, comments: comments.trim() || null });
      toast.success('Thank you for your feedback.');
      onSaved?.(complaint);
    } catch (error) {
      const fields = getFieldErrors(error);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {formError && <Alert tone="error">{formError}</Alert>}
      <StarRating
        value={rating}
        onChange={(value) => {
          setRating(value);
          setErrors({});
        }}
        error={errors.rating}
        name={`rating-${complaintId}`}
      />
      <FormField label="Comments (optional)" htmlFor={`comments-${complaintId}`} error={errors.comments}>
        <Textarea
          id={`comments-${complaintId}`}
          rows={3}
          maxLength={1000}
          placeholder="How was the service? Anything we could do better?"
          value={comments}
          onChange={(event) => setComments(event.target.value)}
        />
      </FormField>
      <Button type="submit" loading={saving}>
        {submitLabel ?? (existing ? 'Update feedback' : 'Submit feedback')}
      </Button>
    </form>
  );
}
