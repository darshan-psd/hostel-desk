import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import QrCodeImage from './QrCodeImage.jsx';

/**
 * Printable sheet of QR codes. Mounted only while printing: it renders into a
 * print-only container (see .print-root in index.css), waits for the QR
 * images, opens the print dialog, then calls onDone.
 *
 * @param {{ posters: Array<{ key: string, url: string, title: string, subtitle: string }>, onDone: () => void }} props
 */
export default function QrPrintSheet({ posters, onDone }) {
  useEffect(() => {
    const finish = () => onDone();
    window.addEventListener('afterprint', finish);
    const timer = setTimeout(() => window.print(), 600);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('afterprint', finish);
    };
  }, [onDone]);

  return createPortal(
    <div className="print-root">
      <div className={posters.length === 1 ? 'flex justify-center p-6' : 'grid grid-cols-2 gap-6 p-6'}>
        {posters.map((poster) => (
          <div key={poster.key} className="flex break-inside-avoid flex-col items-center rounded-2xl border-2 border-slate-300 p-6 text-center">
            <QrCodeImage value={poster.url} size={posters.length === 1 ? 360 : 230} alt={`QR code: ${poster.title}`} />
            <p className="mt-4 text-2xl font-bold text-slate-900">{poster.title}</p>
            <p className="text-sm text-slate-600">{poster.subtitle}</p>
            <p className="mt-3 text-xs font-semibold text-indigo-700">Scan to register · DSU Help Desk · Dhanalakshmi Srinivasan University</p>
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
