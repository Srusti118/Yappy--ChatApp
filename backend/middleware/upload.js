import multer from 'multer'
import AppError from '../utils/AppError.js'

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024 // 20 MB

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/heic',
  'image/heif',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
])

const storage = multer.memoryStorage()

function fileFilter(req, file, cb) {
  const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase()
  if (ALLOWED_MIME_TYPES.has(baseMime)) {
    cb(null, true)
  } else {
    cb(new AppError(`Unsupported file type: ${file.mimetype}`, 400), false)
  }
}

export const uploadMiddleware = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 5,
  },
})
