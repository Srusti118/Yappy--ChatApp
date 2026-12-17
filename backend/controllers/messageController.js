import { z } from 'zod'
import Message from '../models/messageModel.js'
import { User, toClientUser } from '../models/userModel.js'
import {
  assertConversationMember,
  createAndBroadcastMessage,
  deleteExistingMessage,
  editExistingMessage,
  markConversationAsRead,
  serializeMessage,
  toggleMessagePin,
  toggleMessageReaction,
} from '../services/chatService.js'

export const sendMessageSchema = z.object({
  clientMessageId: z.string().max(100).optional(),
  type: z.enum(['text', 'image', 'video', 'audio', 'voice', 'file', 'system', 'call']).optional(),
  isEncrypted: z.boolean().optional(),
  ciphertext: z.string().optional(),
  iv: z.string().optional(),
  encryption: z
    .object({
      algorithm: z.string().optional(),
      curve: z.string().optional(),
      keyVersion: z.number().optional(),
      senderPublicKeyJwk: z.record(z.string(), z.unknown()).nullable().optional(),
    })
    .optional(),
  content: z.string().max(5000).optional(),
  attachments: z.array(z.record(z.string(), z.unknown())).max(5).optional(),
  replyTo: z.record(z.string(), z.unknown()).nullable().optional(),
  forwardedFrom: z.record(z.string(), z.unknown()).nullable().optional(),
})

export const editMessageSchema = z.object({
  isEncrypted: z.boolean().optional(),
  ciphertext: z.string().optional(),
  iv: z.string().optional(),
  encryption: z.record(z.string(), z.unknown()).optional(),
  content: z.string().max(5000).optional(),
})

export const reactionSchema = z.object({
  emoji: z.string().min(1).max(16),
})

export async function getMessages(req, res) {
  const { conversationId } = req.params
  const conversation = await assertConversationMember(conversationId, req.userId)
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100)
  const before = req.query.before ? new Date(String(req.query.before)) : null

  const query = {
    conversationId: conversation._id,
    deletedFor: { $ne: String(req.userId) },
  }

  if (before && !Number.isNaN(before.getTime())) {
    query.createdAt = { $lt: before }
  }

  const messages = await Message.find(query)
    .sort({ createdAt: -1 })
    .limit(limit + 1)

  const hasMore = messages.length > limit
  const sliced = (hasMore ? messages.slice(0, limit) : messages).reverse()

  res.json({
    messages: sliced.map(serializeMessage),
    hasMore,
  })
}

export async function sendMessage(req, res) {
  const { conversationId } = req.params
  const io = req.app.get('io')
  const onlineUsers = req.app.get('onlineUsers')

  const result = await createAndBroadcastMessage({
    conversationId,
    senderId: req.userId,
    payload: req.body,
    io,
    onlineUsers,
  })

  res.status(result.deduplicated ? 200 : 201).json({
    message: result.message,
    deduplicated: result.deduplicated,
  })
}

export async function markAsRead(req, res) {
  const { conversationId } = req.params
  const io = req.app.get('io')
  const result = await markConversationAsRead({
    conversationId,
    userId: req.userId,
    io,
  })
  res.json(result)
}

export async function editMessage(req, res) {
  const { messageId } = req.params
  const io = req.app.get('io')
  const updated = await editExistingMessage({
    messageId,
    userId: req.userId,
    payload: req.body,
    io,
  })
  res.json({ message: updated })
}

export async function deleteMessage(req, res) {
  const { messageId } = req.params
  const mode = req.query.mode === 'everyone' ? 'everyone' : 'me'
  const io = req.app.get('io')
  const result = await deleteExistingMessage({
    messageId,
    userId: req.userId,
    mode,
    io,
  })
  res.json(result)
}

export async function reactToMessage(req, res) {
  const { messageId } = req.params
  const io = req.app.get('io')
  const user = await User.findById(req.userId)
  const clientUser = toClientUser(user)
  const updated = await toggleMessageReaction({
    messageId,
    userId: req.userId,
    username: clientUser?.username || '',
    emoji: req.body.emoji,
    io,
  })
  res.json({ message: updated })
}

export async function pinMessage(req, res) {
  const { messageId } = req.params
  const io = req.app.get('io')
  const result = await toggleMessagePin({
    messageId,
    userId: req.userId,
    io,
  })
  res.json(result)
}
