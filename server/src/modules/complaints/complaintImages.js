import { ApiError } from '../../utils/ApiError.js';
import { detectImageType } from '../../utils/imageTypes.js';
import { logger } from '../../utils/logger.js';
import { removeFile, saveFile } from '../../integrations/storage/index.js';

/** Check count and real file type (from the bytes) of uploaded photos. */
export function inspectImages(files, maxImages) {
  if (files.length > maxImages) {
    throw ApiError.validation('Too many photos.', {
      images: maxImages <= 0 ? 'No more photos can be added' : `You can attach up to ${maxImages} photos`,
    });
  }
  return files.map((file) => {
    const type = detectImageType(file.buffer);
    if (!type) {
      throw ApiError.validation('Unsupported file.', {
        images: `"${file.originalname}" is not a valid JPG, PNG or WebP image`,
      });
    }
    return { file, type };
  });
}

/** Write inspected images to private storage; returns rows ready for complaint_images. */
export async function storeImages(inspected) {
  const saved = [];
  try {
    for (const { file, type } of inspected) {
      const storageKey = await saveFile(file.buffer, { prefix: 'complaints', ext: type.ext });
      saved.push({ storageKey, mimeType: type.mime, sizeBytes: file.size, originalName: file.originalname?.slice(0, 255) || null });
    }
    return saved;
  } catch (err) {
    await discardImages(saved);
    throw err;
  }
}

/** Remove files written for a request whose database work failed. */
export async function discardImages(saved) {
  await Promise.all(
    saved.map((image) =>
      removeFile(image.storageKey).catch((err) => logger.warn('Could not remove orphaned upload', err)),
    ),
  );
}
