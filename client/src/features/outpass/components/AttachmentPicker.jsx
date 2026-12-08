import { useRef, useState } from 'react';
import { FileText, FileUp, X } from 'lucide-react';
import { formatBytes } from '@/utils/files.js';
import { cn } from '@/utils/cn.js';

const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

/** PDF and image picker. `existing` are files already saved with a draft. The server checks the real contents again. */
export default function AttachmentPicker({ id, files, existing = [], maxFiles, maxSizeMb, onChange, onRemoveExisting, disabled, invalid }) {
  const input = useRef(null);
  const [problems, setProblems] = useState([]);
  const remaining = maxFiles - files.length - existing.length;

  const add = (picked) => {
    const found = [];
    const accepted = [];
    for (const file of picked) {
      if (!TYPES.includes(file.type)) found.push(`"${file.name}" is not a PDF, JPG, PNG or WebP file.`);
      else if (file.size > maxSizeMb * 1024 * 1024) found.push(`"${file.name}" is larger than ${maxSizeMb} MB.`);
      else if (accepted.length >= remaining) found.push(`"${file.name}" was not added: at most ${maxFiles} files.`);
      else accepted.push(file);
    }
    setProblems(found);
    if (accepted.length) onChange([...files, ...accepted]);
  };
  const row = (key, name, size, remove) => (
    <li key={key} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2">
      <FileText className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{name}</span>
      <span className="text-xs text-slate-500">{formatBytes(size)}</span>
      <button type="button" disabled={disabled} onClick={remove} aria-label={`Remove ${name}`} className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><X className="size-4" /></button>
    </li>
  );

  return (
    <div>
      <button id={id} type="button" disabled={disabled || remaining <= 0} onClick={() => input.current.click()} aria-describedby={`${id}-message`} data-invalid={invalid || undefined}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); if (!disabled && remaining > 0) add([...event.dataTransfer.files]); }}
        className={cn('flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-4 py-5 text-sm font-semibold text-brand-700 outline-none transition',
          'hover:border-brand-300 focus-visible:ring-4 focus-visible:ring-brand-500/20 disabled:cursor-not-allowed disabled:opacity-60')}>
        <FileUp className="size-5" aria-hidden="true" /> {remaining > 0 ? 'Add documents' : 'No more files can be added'}
      </button>
      <input ref={input} type="file" hidden multiple accept={TYPES.join(',')} data-testid="attachments" onChange={(event) => { add([...event.target.files]); event.target.value = ''; }} />
      {problems.length > 0 && <ul role="alert" className="mt-2 space-y-1 text-xs font-medium text-red-600">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      {files.length + existing.length > 0 && (
        <ul className="mt-3 space-y-2">
          {existing.map((file) => row(`saved-${file.id}`, file.name, file.size, () => onRemoveExisting(file.id)))}
          {files.map((file, index) => row(`${file.name}-${index}`, file.name, file.size, () => onChange(files.filter((_, i) => i !== index))))}
        </ul>
      )}
    </div>
  );
}
