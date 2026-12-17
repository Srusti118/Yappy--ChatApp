import mongoose from 'mongoose'

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    name: {
      type: String,
    },
    image: {
      type: String,
    },
    avatar: {
      type: String,
      default: '',
    },
    bio: {
      type: String,
      default: 'Happy yapping!',
      maxlength: 160,
    },
    username: {
      type: String,
      unique: true,
      sparse: true,
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    lastSeen: {
      type: Date,
      default: Date.now,
    },
    publicKeyJwk: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    keyFingerprint: {
      type: String,
      default: '',
    },
    keyUpdatedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'user',
  }
)

const User = mongoose.model('User', userSchema, 'user')

export function toClientUser(user) {
  if (!user) return null
  const id = user._id ? user._id.toString() : String(user.id || '')
  return {
    id,
    username: user.username || user.name || user.email?.split('@')[0] || 'User',
    name: user.name || user.username || '',
    email: user.email,
    avatar: user.avatar || user.image || '',
    bio: user.bio || 'Happy yapping!',
    isOnline: Boolean(user.isOnline),
    lastSeen: user.lastSeen || user.updatedAt || null,
    publicKeyJwk: user.publicKeyJwk || null,
    keyFingerprint: user.keyFingerprint || '',
    keyUpdatedAt: user.keyUpdatedAt || null,
  }
}

export async function removeById(userId) {
  await User.findByIdAndDelete(userId)
}

export { User }
