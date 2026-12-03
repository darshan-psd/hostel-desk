import QRCode from 'qrcode';

export function qrDataUrl(value, width = 512) {
  return QRCode.toDataURL(value, { width, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0f172a', light: '#ffffff' } });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

/** Largest font size (≤ `size`) at which `text` fits in `maxWidth`. */
function fitFont(ctx, text, size, maxWidth, style) {
  let current = size;
  ctx.font = `${style} ${current}px system-ui, -apple-system, Segoe UI, sans-serif`;
  while (current > 24 && ctx.measureText(text).width > maxWidth) {
    current -= 4;
    ctx.font = `${style} ${current}px system-ui, -apple-system, Segoe UI, sans-serif`;
  }
}

/**
 * Download a print-ready PNG: the QR code with its label underneath
 * (the hostel name for a hostel code, the room for a room code).
 */
export async function downloadQrPoster({ url, title, subtitle, filename }) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 1560;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const qr = await loadImage(await qrDataUrl(url, 1000));
  ctx.drawImage(qr, 100, 80, 1000, 1000);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  fitFont(ctx, title, 84, 1080, 'bold');
  ctx.fillText(title, 600, 1200);
  ctx.fillStyle = '#475569';
  fitFont(ctx, subtitle, 44, 1080, 'normal');
  ctx.fillText(subtitle, 600, 1275);
  ctx.fillStyle = '#3538cd';
  ctx.font = '600 40px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('Scan to register · DSU Help Desk', 600, 1420);

  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Poster details (label + filename) for a room returned by the admin rooms API. */
export const qrPosterFor = (room) => ({
  key: `room-${room.id}`,
  url: room.qr.registrationUrl,
  title: `Room ${room.roomNumber}`,
  subtitle: `${room.location.hostel.name} · ${room.location.block.name} · ${room.location.floor.label ?? `Floor ${room.location.floor.number}`}`,
  filename: `qr-${room.location.hostel.code}-${room.location.block.code}-${room.roomNumber}.png`.toLowerCase(),
});

/** Poster details for a hostel's registration code (students pick their floor and room after scanning). */
export const hostelQrPoster = (hostel) => ({
  key: `hostel-${hostel.id}`,
  url: hostel.qr.registrationUrl,
  title: hostel.name,
  subtitle: 'Scan, then choose your floor and room',
  filename: `qr-${hostel.code}.png`.toLowerCase(),
});
