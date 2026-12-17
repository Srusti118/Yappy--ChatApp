import path from 'path'
import fs from 'fs/promises'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import { cloudinary, isCloudinaryConfigured } from '../config/cloudinary.js'
import AppError from '../utils/AppError.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const LOCAL_UPLOAD_DIR = path.resolve(__dirname, '../uploads')

function resolveResourceType(mimeType) {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType.startsWith('video/')) return 'video'
  if (mimeType.startsWith('audio/')) return 'audio'
  return 'raw'
}

function uploadBufferToCloudinary(buffer, folder, resourceType) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: resourceType === 'audio' ? 'video' : resourceType,
      },
      (error, result) => {
        if (error) {
          const message = error.message || error.error?.message || 'Cloudinary upload failed'
          return reject(new AppError(message, error.http_code || 502))
        }
        resolve(result)
      }
    )
    stream.end(buffer)
  })
}

async function saveBufferLocally(buffer, originalName) {
  await fs.mkdir(LOCAL_UPLOAD_DIR, { recursive: true })
  const ext = path.extname(originalName || '').slice(0, 12) || ''
  const safeBase = path
    .basename(originalName || 'file', ext)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40)
  const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeBase}${ext}`
  const dest = path.join(LOCAL_UPLOAD_DIR, filename)
  await fs.writeFile(dest, buffer)
  return filename
}

export async function uploadFile(req, res) {
  if (!req.file) {
    throw new AppError('No file provided', 400)
  }

  const { buffer, originalname, mimetype, size } = req.file
  const baseMime = (mimetype || 'application/octet-stream').split(';')[0].trim()
  const resourceType = resolveResourceType(baseMime)

  if (isCloudinaryConfigured) {
    const result = await uploadBufferToCloudinary(buffer, 'yappy_media', resourceType)
    return res.status(201).json({
      file: {
        url: result.secure_url,
        publicId: result.public_id,
        name: originalname,
        mimeType: baseMime,
        size,
        resourceType,
        storage: 'cloudinary',
      },
    })
  }

  const filename = await saveBufferLocally(buffer, originalname)
  const baseUrl = `${req.protocol}://${req.get('host')}`
  return res.status(201).json({
    file: {
      url: `${baseUrl}/uploads/${filename}`,
      publicId: filename,
      name: originalname,
      mimeType: baseMime,
      size,
      resourceType,
      storage: 'local',
    },
  })
}
