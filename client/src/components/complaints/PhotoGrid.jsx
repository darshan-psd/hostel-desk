import { useState } from 'react';
import { ImageOff, Maximize2 } from 'lucide-react';
import ImageViewer from '@/components/ui/ImageViewer.jsx';
import { fileUrl } from '@/utils/files.js';

/** Thumbnails of complaint photos (signed URLs); click to view full size. */
export default function PhotoGrid({ images, emptyText = 'No photos attached.' }) {
  const [viewing, setViewing] = useState(null);
  const [broken, setBroken] = useState({});

  if (!images?.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <ImageOff className="size-4" aria-hidden="true" />
        {emptyText}
      </p>
    );
  }

  const viewerImages = images.map((image, index) => ({
    src: fileUrl(image.url),
    alt: `Complaint photo ${index + 1}`,
    caption: image.originalName,
  }));

  return (
    <>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {images.map((image, index) => (
          <li key={image.id}>
            <button
              type="button"
              onClick={() => setViewing(index)}
              className="group relative block w-full overflow-hidden rounded-xl outline-none ring-1 ring-slate-200 focus-visible:ring-4 focus-visible:ring-brand-500/30"
              aria-label={`View photo ${index + 1} full size`}
            >
              {broken[image.id] ? (
                <span className="grid aspect-square place-items-center bg-slate-100 text-slate-400">
                  <ImageOff className="size-5" aria-hidden="true" />
                </span>
              ) : (
                <img
                  src={fileUrl(image.url)}
                  alt={`Complaint photo ${index + 1}`}
                  loading="lazy"
                  onError={() => setBroken((current) => ({ ...current, [image.id]: true }))}
                  className="aspect-square w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                />
              )}
              <span className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-lg bg-slate-900/50 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                <Maximize2 className="size-3.5" aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ImageViewer images={viewerImages} index={viewing} onIndexChange={setViewing} onClose={() => setViewing(null)} />
    </>
  );
}
