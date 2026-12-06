import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleAlert, Send } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import ImageUploader from '@/components/complaints/ImageUploader.jsx';
import PriorityPicker from '@/components/complaints/PriorityPicker.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardFooter } from '@/components/ui/Card.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import CategoryPicker from './CategoryPicker.jsx';
import ProblemPicker from './ProblemPicker.jsx';

const DESCRIPTION_MAX = 2000;

function Section({ number, id, title, description, error, children }) {
  return (
    <section className="border-b border-slate-100 px-5 py-6 last:border-b-0 sm:px-6">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">
          {number}
        </span>
        <div>
          <h2 id={id} className="text-[15px] font-semibold text-slate-900">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
        </div>
      </div>
      <div className="sm:pl-9">
        {children}
        {error && (
          <p className="mt-2 flex items-start gap-1 text-xs font-medium text-red-600" role="alert">
            <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
      </div>
    </section>
  );
}

export default function ComplaintForm({ options }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { categories, uploads, stateClassifications = [] } = options;

  const [categoryId, setCategoryId] = useState(null);
  const [problemId, setProblemId] = useState(null);
  const [customProblem, setCustomProblem] = useState('');
  const [stateClassificationId, setStateClassificationId] = useState(null);
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [photos, setPhotos] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);

  const category = useMemo(() => categories.find((item) => item.id === categoryId), [categories, categoryId]);
  const problem = category?.problems.find((item) => item.id === problemId);
  const needsState = Boolean(category?.requiresStateClassification);
  // Section numbers shift when the category asks for a state / menu section.
  const step = (base) => (category ? base + (needsState ? 1 : 0) : base - 1);

  const clearError = (field) => setErrors((current) => ({ ...current, [field]: undefined }));

  const chooseCategory = (id) => {
    setCategoryId(id);
    setProblemId(null);
    setCustomProblem('');
    setStateClassificationId(null);
    clearError('categoryId');
  };

  const validate = () => {
    const found = {};
    if (!categoryId) found.categoryId = 'Choose the category that best fits the problem';
    else if (!problemId) found.problemId = 'Choose the problem';
    if (needsState && !stateClassificationId) found.stateClassificationId = 'Choose the state / menu section';
    if (problem?.isOther && customProblem.trim().length < 3) found.customProblem = 'Describe the problem in a few words';
    if (description.length > DESCRIPTION_MAX) found.description = `Keep the description under ${DESCRIPTION_MAX} characters`;
    if (!priority) found.priority = 'Choose how urgent this is';
    return found;
  };

  const scrollToFirstError = () =>
    requestAnimationFrame(() =>
      document.querySelector('[data-invalid="true"], [aria-invalid="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    );

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) {
      scrollToFirstError();
      return;
    }

    setSubmitting(true);
    setProgress(0);
    try {
      const complaint = await studentApi.createComplaint(
        {
          categoryId,
          problemId,
          customProblem: problem?.isOther ? customProblem.trim() : undefined,
          stateClassificationId: needsState ? stateClassificationId : undefined,
          description: description.trim(),
          priority,
        },
        photos.map((item) => item.file),
        setProgress,
      );
      toast.success(`Complaint submitted successfully. Your complaint token is ${complaint.ticketId}.`);
      navigate(`/student/complaints/${complaint.id}/submitted`, { replace: true });
    } catch (error) {
      const fields = getFieldErrors(error);
      setErrors(fields);
      if (Object.keys(fields).length) scrollToFirstError();
      else setFormError(getErrorMessage(error));
      setSubmitting(false);
    }
  };

  const uploading = submitting && photos.length > 0 && progress < 100;

  return (
    <Card>
      <form onSubmit={handleSubmit} noValidate>
        {formError && (
          <div className="px-5 pt-5 sm:px-6">
            <Alert tone="error">{formError}</Alert>
          </div>
        )}

        <Section number={1} id="category-label" title="What kind of problem is it?" error={errors.categoryId}>
          <CategoryPicker
            categories={categories}
            value={categoryId}
            onChange={chooseCategory}
            error={errors.categoryId}
            labelledBy="category-label"
          />
        </Section>

        {category && (
          <Section
            number={2}
            id="problem-label"
            title="Which problem?"
            description={`Common ${category.name.toLowerCase()} problems. Choose “Other Problem” if yours isn’t listed.`}
            error={errors.problemId}
          >
            <ProblemPicker
              problems={category.problems}
              value={problemId}
              onChange={(id) => {
                setProblemId(id);
                clearError('problemId');
              }}
              error={errors.problemId}
              labelledBy="problem-label"
            />
            {problem?.isOther && (
              <FormField label="Describe the problem" htmlFor="customProblem" error={errors.customProblem} required className="mt-5">
                <Input
                  id="customProblem"
                  maxLength={200}
                  autoFocus
                  placeholder="e.g. Window latch is broken"
                  value={customProblem}
                  onChange={(event) => {
                    setCustomProblem(event.target.value);
                    clearError('customProblem');
                  }}
                  error={errors.customProblem}
                  aria-describedby="customProblem-message"
                />
              </FormField>
            )}
          </Section>
        )}

        {category && needsState && (
          <Section
            number={3}
            id="state-label"
            title="Which state / menu section?"
            description="Food complaints are sorted by the kitchen section that served the meal."
            error={errors.stateClassificationId}
          >
            {stateClassifications.length ? (
              <div role="radiogroup" aria-labelledby="state-label" className="flex flex-wrap gap-2" data-invalid={errors.stateClassificationId ? 'true' : undefined}>
                {stateClassifications.map((state) => {
                  const selected = state.id === stateClassificationId;
                  return (
                    <button
                      key={state.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setStateClassificationId(state.id);
                        clearError('stateClassificationId');
                      }}
                      className={
                        selected
                          ? 'rounded-xl border-2 border-brand-500 bg-brand-25 px-4 py-2.5 text-left text-sm font-semibold text-brand-800'
                          : 'rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-left text-sm font-medium text-slate-700 hover:border-slate-300'
                      }
                    >
                      {state.name}
                      <span className="ml-1.5 font-mono text-xs text-slate-500">{state.code}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No sections are configured. Contact the hostel office.</p>
            )}
          </Section>
        )}

        <Section
          number={step(3)}
          id="description-label"
          title="Additional details"
          description="Optional, but it helps: where exactly, since when, anything you've already tried."
        >
          <FormField htmlFor="description" error={errors.description}>
            <Textarea
              id="description"
              rows={4}
              maxLength={DESCRIPTION_MAX}
              showCount
              aria-labelledby="description-label"
              placeholder="e.g. The fan near the window stops after a few minutes and makes a burning smell."
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                clearError('description');
              }}
              error={errors.description}
            />
          </FormField>
        </Section>

        <Section
          number={step(4)}
          id="priority-label"
          title="How urgent is it?"
          description="Choose Emergency only for safety risks. The hostel office may adjust the priority."
          error={errors.priority}
        >
          <PriorityPicker
            value={priority}
            onChange={(value) => {
              setPriority(value);
              clearError('priority');
            }}
            error={errors.priority}
            labelledBy="priority-label"
          />
          {priority === 'emergency' && (
            <Alert tone="warning" className="mt-4">
              For immediate danger, such as fire or sparking wires, also call the warden right away.
            </Alert>
          )}
        </Section>

        <Section
          number={step(5)}
          id="photos-label"
          title="Photos"
          description="Optional. A clear photo helps the maintenance team bring the right tools."
        >
          {uploads.maxImages > 0 ? (
            <ImageUploader
              items={photos}
              onChange={(items) => {
                setPhotos(items);
                clearError('images');
              }}
              maxFiles={uploads.maxImages}
              maxSizeMb={uploads.maxSizeMb}
              allowedTypes={uploads.allowedTypes}
              error={errors.images}
              disabled={submitting}
            />
          ) : (
            <p className="text-sm text-slate-500">Photo uploads are currently turned off.</p>
          )}
        </Section>

        <CardFooter className="flex-col-reverse gap-2 sm:flex-row">
          <Button variant="secondary" to="/student" disabled={submitting} className="w-full sm:w-auto">
            Cancel
          </Button>
          <Button type="submit" loading={submitting} leftIcon={Send} className="w-full sm:w-auto">
            {uploading ? `Uploading ${progress}%…` : submitting ? 'Submitting…' : 'Submit complaint'}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
