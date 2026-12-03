import { ChevronLeft, ChevronRight } from 'lucide-react';
import Modal from './Modal.jsx';

/** Full-size view of one image from a set, with previous/next controls. */
export default function ImageViewer({ images, index, onIndexChange, onClose }) {
  const open = index !== null && index !== undefined && images[index];
  if (!open) return null;
  const image = images[index];
  const hasMany = images.length > 1;
  const go = (delta) => onIndexChange((index + delta + images.length) % images.length);

  return (
    <Modal open onClose={onClose} size="xl" title={`Photo ${index + 1} of ${images.length}`}>
      <div className="relative -mx-1 flex items-center justify-center rounded-xl bg-slate-900/95 p-2">
        <img
          src={image.src}
          alt={image.alt ?? `Photo ${index + 1}`}
          className="max-h-[70dvh] w-auto max-w-full rounded-lg object-contain"
        />
        {hasMany && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              className="absolute left-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-700 shadow-pop transition hover:bg-white"
              aria-label="Previous photo"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              className="absolute right-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-700 shadow-pop transition hover:bg-white"
              aria-label="Next photo"
            >
              <ChevronRight className="size-5" />
            </button>
          </>
        )}
      </div>
      {image.caption && <p className="mt-3 truncate text-center text-sm text-slate-500">{image.caption}</p>}
    </Modal>
  );
}
