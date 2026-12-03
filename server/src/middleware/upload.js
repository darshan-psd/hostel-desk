import multer from 'multer';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { ALLOWED_IMAGE_TYPES } from '../utils/imageTypes.js';

/** Absolute ceiling per request; the per-complaint limit comes from system settings. */
export const MAX_FILES_PER_REQUEST = 10;

/**
 * Multipart parser for complaint photos. Files are held in memory (bounded by
 * the size and count limits) so their real type can be checked from the bytes
 * before anything is written to disk.
 */
export const complaintImagesUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.maxUploadBytes,
    files: MAX_FILES_PER_REQUEST,
    fields: 20,
    fieldSize: 10 * 1024,
    parts: MAX_FILES_PER_REQUEST + 20,
  },
  fileFilter(_req, file, callback) {
    if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      callback(ApiError.validation('Unsupported file type.', { images: `"${file.originalname}" is not a JPG, PNG or WebP image` }));
      return;
    }
    callback(null, true);
  },
}).array('images', MAX_FILES_PER_REQUEST);
