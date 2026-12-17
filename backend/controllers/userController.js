import { z } from 'zod'
import mongoose from 'mongoose'
import { User, toClientUser } from '../models/userModel.js'
import AppError from '../utils/AppError.js'

export const updateProfileSchema = z.object({
  username: z.string().min(2).max(32).optional(),
  name: z.string().min(1).max(60).optional(),
  bio: z.string().max(160).optional(),
  avatar: z.string().max(1000).optional(),
})

export const updatePublicKeySchema = z.object({
  publicKeyJwk: z.object({
    kty: z.literal('EC'),
    crv: z.literal('P-256'),
    x: z.string().min(10),
    y: z.string().min(10),
    ext: z.boolean().optional(),
    key_ops: z.array(z.string()).optional(),
  }),
  keyFingerprint: z.string().min(8).max(128),
})

export async function getMe(req, res) {
  const user = await User.findById(req.userId)
  if (!user) {
    throw new AppError('User not found', 404)
  }
  res.json({ user: toClientUser(user) })
}

export async function updateMe(req, res) {
  const updates = {}
  const { username, name, bio, avatar } = req.body

  if (username !== undefined) {
    const existing = await User.findOne({
      username,
      _id: { $ne: req.userId },
    })
    if (existing) {
      throw new AppError('Username is already taken', 409)
    }
    updates.username = username
  }
  if (name !== undefined) updates.name = name
  if (bio !== undefined) updates.bio = bio
  if (avatar !== undefined) {
    updates.avatar = avatar
    updates.image = avatar
  }

  const user = await User.findByIdAndUpdate(
    req.userId,
    { $set: updates },
    { returnDocument: 'after' }
  )

  if (!user) {
    throw new AppError('User not found', 404)
  }

  const clientUser = toClientUser(user)
  const io = req.app.get('io')
  if (io) {
    io.emit('user:directory-updated', { user: clientUser })
  }

  res.json({ user: clientUser })
}

export async function updatePublicKey(req, res) {
  const { publicKeyJwk, keyFingerprint } = req.body

  const user = await User.findByIdAndUpdate(
    req.userId,
    {
      $set: {
        publicKeyJwk,
        keyFingerprint,
        keyUpdatedAt: new Date(),
      },
    },
    { returnDocument: 'after' }
  )

  if (!user) {
    throw new AppError('User not found', 404)
  }

  const clientUser = toClientUser(user)
  const io = req.app.get('io')
  if (io) {
    io.emit('user:key-updated', {
      userId: req.userId,
      publicKeyJwk,
      keyFingerprint,
    })
    io.emit('user:directory-updated', { user: clientUser })
  }

  res.json({ user: clientUser })
}

export async function listUsers(req, res) {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
  const filter = {
    _id: { $ne: req.userId },
  }

  if (q) {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(escaped, 'i')
    filter.$or = [
      { username: regex },
      { name: regex },
      { email: regex },
    ]
  }

  const users = await User.find(filter)
    .sort({ isOnline: -1, updatedAt: -1 })
    .limit(50)

  res.json({ users: users.map(toClientUser) })
}

export async function getUserById(req, res) {
  const { userId } = req.params
  if (!mongoose.isValidObjectId(userId)) {
    throw new AppError('Invalid user ID', 400)
  }

  const user = await User.findById(userId)
  if (!user) {
    throw new AppError('User not found', 404)
  }

  res.json({ user: toClientUser(user) })
}
