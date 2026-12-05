import { ApiError } from '../../utils/ApiError.js';
import { verifyFileSignature } from '../../utils/signedUrl.js';
import { fileExists, openReadStream } from '../../integrations/storage/index.js';
import { findImage } from '../complaints/complaints.repository.js';

export async function complaintImage(req, res) {
  const { id } = req.validated.params;
  const check = verifyFileSignature('complaint-images', id, req.query.exp, req.query.sig);
  if (check === 'expired') throw ApiError.forbidden('This image link has expired. Refresh the page to see it.', 'LINK_EXPIRED');
  if (check !== 'ok') throw ApiError.forbidden('This image link is not valid.', 'LINK_INVALID');

  const image = await findImage(id);
  if (!image || !(await fileExists(image.storage_key))) throw ApiError.notFound('Image not found.', 'FILE_NOT_FOUND');

  const secondsLeft = Math.max(0, Number(req.query.exp) - Math.floor(Date.now() / 1000));
  res.set({
    'Content-Type': image.mime_type,
    'Content-Length': String(image.size_bytes),
    'Cache-Control': `private, max-age=${secondsLeft}`,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
  });

  await new Promise((resolve, reject) => {
    const stream = openReadStream(image.storage_key);
    stream.on('error', reject);
    res.on('close', resolve);
    stream.pipe(res);
  });
}
