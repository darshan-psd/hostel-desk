import { useEffect, useState } from 'react';
import { cn } from '@/utils/cn.js';
import { qrDataUrl } from '@/utils/qr.js';

/** Renders `value` as a QR code image (generated in the browser). */
export default function QrCodeImage({ value, size = 180, className, alt = 'QR code' }) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let active = true;
    qrDataUrl(value, size * 2)
      .then((url) => active && setSrc(url))
      .catch(() => active && setSrc(''));
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!src) return <div style={{ width: size, height: size }} className={cn('animate-pulse rounded-lg bg-slate-100', className)} />;
  return <img src={src} width={size} height={size} alt={alt} className={cn('rounded-lg', className)} />;
}
