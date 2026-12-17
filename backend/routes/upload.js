import express from 'express'
import rateLimit from 'express-rate-limit'
import auth from '../middleware/auth.js'
import { uploadMiddleware } from '../middleware/upload.js'
import * as uploadController from '../controllers/uploadController.js'

const router = express.Router()

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many uploads, please try again shortly.' },
})

router.use(auth)
router.post('/', uploadLimiter, uploadMiddleware.single('file'), uploadController.uploadFile)

export default router
