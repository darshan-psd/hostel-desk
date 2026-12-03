import { useEffect, useRef, useState } from 'react';
import { CircleAlert, ImagePlus, X } from 'lucide-react';
import { cn } from '@/utils/cn.js';
import { formatBytes } from '@/utils/files.js';

const TYPE_LABELS = { 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WebP' };
let nextId = 0;

/**
 * Photo picker with drag & drop, previews and client-side checks
 * (the server re-checks everything, including the real file type).
 *
 * @param {{ items: Array<{ id: number, file: File, previewUrl: string }>, onChange: (items) => void,
 *           maxFiles: number, maxSizeMb: number, allowedTypes: string[], error?: string, disabled?: boolean }} props
 */
export default function ImageUploader({ items, onChange, maxFiles, maxSizeMb, allowedTypes, error, disabled, id = 'images' }) {
  const inputRef = useRef(null);
  const itemsRef = useRef(items);
  const [dragging, setDragging] = useState(false);
  const [problems, setProblems] = useState([]);

  useEffect(() => {
    itemsRef.current = items;
  });

  // Release preview object URLs when the uploader goes away.
  useEffect(() => () => itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl)), []);

  const typeList = allowedTypes.map((type) => TYPE_LABELS[type] ?? type).join(', ');
  const remaining = maxFiles - items.length;

  const addFiles = (fileList) => {
    const found = [];
    const accepted = [];
    for (const file of fileList) {
      if (!allowedTypes.includes(file.type)) found.push(`"${file.name}" isn't a ${typeList} image.`);
      else if (file.size > maxSizeMb * 1024 * 1024) found.push(`"${file.name}" is larger than ${maxSizeMb} MB.`);
      else accepted.push(file);
    }
    if (accepted.length > remaining) {
      found.push(`You can attach up to ${maxFiles} photos.`);
      accepted.length = Math.max(0, remaining);
    }
    setProblems(found);
    if (accepted.length) {
      onChange([
        ...items,
        ...accepted.map((file) => {
          nextId += 1;
          return { id: nextId, file, previewUrl: URL.createObjectURL(file) };
        }),
      ]);
    }
  };

  const remove = (item) => {
    URL.revokeObjectURL(item.previewUrl);
    onChange(items.filter((other) => other.id !== item.id));
    setProblems([]);
  };

  const onDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) addFiles(event.dataTransfer.files);
  };

  const messages = [...problems, ...(error ? [error] : [])];

  return (
    <div>
      {remaining > 0 && (
        <button
          type="button"
          id={id}
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          aria-describedby={`${id}-hint`}
          className={cn(
            'flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-7 text-center outline-none transition',
            'focus-visible:ring-4 focus-visible:ring-brand-500/20 disabled:cursor-not-allowed disabled:opacity-60',
            dragging ? 'border-brand-400 bg-brand-25' : 'border-slate-300 bg-slate-50/60 hover:border-brand-300 hover:bg-brand-25/60',
            messages.length && 'border-red-300',
          )}
        >
          <span className="grid size-11 place-items-center rounded-xl bg-white text-brand-600 shadow-xs ring-1 ring-slate-200">
            <ImagePlus className="size-5" aria-hidden="true" />
          </span>
          <span className="mt-3 text-sm font-semibold text-slate-800">
            <span className="text-brand-700">Add photos</span> <span className="hidden sm:inline">or drag them here</span>
          </span>
          <span id={`${id}-hint`} className="mt-1 text-xs text-slate-500">
            {typeList} · up to {maxSizeMb} MB each · {remaining} of {maxFiles} remaining
          </span>
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={allowedTypes.join(',')}
        multiple
        hidden
        onChange={(event) => {
          addFiles(event.target.files);
          event.target.value = '';
        }}
      />

      {messages.length > 0 && (
        <ul className="mt-2 space-y-1" role="alert">
          {messages.map((message) => (
            <li key={message} className="flex items-start gap-1 text-xs font-medium text-red-600">
              <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              {message}
            </li>
          ))}
        </ul>
      )}

      {items.length > 0 && (
        <ul className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
          {items.map((item) => (
            <li key={item.id} className="group relative">
              <img
                src={item.previewUrl}
                alt={`Preview of ${item.file.name}`}
                className="aspect-square w-full rounded-xl object-cover ring-1 ring-slate-200"
              />
              <span className="pointer-events-none absolute inset-x-1 bottom-1 truncate rounded-md bg-slate-900/60 px-1.5 py-0.5 text-[10px] font-medium text-white">
                {formatBytes(item.file.size)}
              </span>
              <button
                type="button"
                onClick={() => remove(item)}
                disabled={disabled}
                className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full bg-white text-slate-600 shadow-pop ring-1 ring-slate-200 transition hover:bg-red-50 hover:text-red-600"
                aria-label={`Remove ${item.file.name}`}
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
