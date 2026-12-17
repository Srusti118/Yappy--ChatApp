import mongoose from 'mongoose'
import path from 'path'
import { fileURLToPath } from 'url'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import rateLimit from 'express-rate-limit'
import swaggerUi from 'swagger-ui-express'
import { createRequire } from 'module'
import { toNodeHandler } from 'better-auth/node'

import { auth, getEnabledSocialProviders } from './config/auth.js'
import { getAllowedOrigins } from './config/origins.js'
import * as authController from './controllers/authController.js'
import authMiddleware from './middleware/auth.js'
import pushRoutes from './routes/push.js'
import userRoutes from './routes/users.js'
import conversationRoutes from './routes/conversations.js'
import messageRoutes from './routes/messages.js'
import uploadRoutes from './routes/upload.js'
import { sanitizeRequest } from './utils/sanitize.js'
import { notFound, errorHandler } from './middleware/errorHandler.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const swaggerDocument = require('./swagger/swagger.json')

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
})

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts, please try again in 15 minutes.' },
})

const app = express()

app.set('trust proxy', 1)

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
)
app.use(globalLimiter)

const allowedOrigins = getAllowedOrigins()

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true)
      }
      return callback(new Error('Not allowed by CORS'))
    },
    credentials: true,
  })
)

// Public capability check for configured OAuth providers
app.get('/api/auth/providers', (req, res) => {
  res.json({ providers: getEnabledSocialProviders() })
})

// Custom account deletion endpoint before Better Auth catch-all
app.delete(
  '/api/auth/deleteaccount',
  authLimiter,
  express.json(),
  cookieParser(),
  authMiddleware,
  authController.deleteAccount
)

// Rate-limit sign-in/sign-up Better Auth routes
app.use('/api/auth/sign-in', authLimiter)
app.use('/api/auth/sign-up', authLimiter)

// Mount Better Auth catch-all endpoint (reads raw req stream)
app.all('/api/auth/*splat', toNodeHandler(auth))

app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'Yappy Chat API is running' })
})

app.get('/health', (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1
  res.status(isDbConnected ? 200 : 503).json({
    status: isDbConnected ? 'ok' : 'degraded',
    db: isDbConnected ? 'connected' : 'disconnected',
    uptime: Math.round(process.uptime()),
  })
})

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument))

// Serve local uploaded media when Cloudinary is not configured
app.use('/uploads', express.static(path.resolve(__dirname, 'uploads')))

app.use(express.json({ limit: '2mb' }))
app.use(cookieParser())
app.use(sanitizeRequest)

app.use('/api/push', pushRoutes)
app.use('/api/users', userRoutes)
app.use('/api/conversations', conversationRoutes)
app.use('/api/messages', messageRoutes)
app.use('/api/upload', uploadRoutes)

app.use(notFound)
app.use(errorHandler)

export default app
