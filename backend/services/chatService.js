import mongoose from 'mongoose'
import Conversation from '../models/conversationModel.js'
import Message from '../models/messageModel.js'
import { User, toClientUser } from '../models/userModel.js'
import AppError from '../utils/AppError.js'
import { sanitizeText } from '../utils/sanitize.js'
import { sendPushToUser } from '../controllers/pushController.js'

const EDIT_WINDOW_MS = 15 * 60 * 1000

export async function hydrateConversations(conversations, currentUserId) {
  const allMemberIds = new Set()
  for (const conv of conversations) {
    for (const memberId of conv.members || []) {
      allMemberIds.add(String(memberId))
    }
  }

  const validObjectIds = Array.from(allMemberIds)
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id))

  const users = validObjectIds.length > 0
    ? await User.find({ _id: { $in: validObjectIds } })
    : []

  const userMap = new Map()
  for (const u of users) {
    const client = toClientUser(u)
    userMap.set(client.id, client)
  }

  return conversations.map((convDoc) => {
    const conv = convDoc.toObject ? convDoc.toObject() : convDoc
    const memberProfiles = (conv.members || [])
      .map((id) => userMap.get(String(id)))
      .filter(Boolean)

    let unreadCount = 0
    if (convDoc.unreadCounts && typeof convDoc.unreadCounts.get === 'function') {
      unreadCount = convDoc.unreadCounts.get(String(currentUserId)) || 0
    } else if (conv.unreadCounts && typeof conv.unreadCounts === 'object') {
      unreadCount = conv.unreadCounts[String(currentUserId)] || 0
    }

    return {
      ...conv,
      id: conv._id.toString(),
      memberProfiles,
      unreadCount,
    }
  })
}

export async function assertConversationMember(conversationId, userId) {
  if (!mongoose.isValidObjectId(conversationId)) {
    throw new AppError('Invalid conversation ID', 400)
  }

  const conversation = await Conversation.findById(conversationId)
  if (!conversation) {
    throw new AppError('Conversation not found', 404)
  }

  if (!conversation.members.includes(String(userId))) {
    throw new AppError('Forbidden: Not a member of this conversation', 403)
  }

  return conversation
}

export function serializeMessage(msgDoc) {
  const msg = msgDoc.toObject ? msgDoc.toObject() : msgDoc
  return {
    ...msg,
    id: msg._id.toString(),
    conversationId: msg.conversationId.toString(),
  }
}

export async function createAndBroadcastMessage({
  conversationId,
  senderId,
  payload,
  io,
  onlineUsers,
}) {
  const conversation = await assertConversationMember(conversationId, senderId)
  const sender = await User.findById(senderId)
  const senderClient = toClientUser(sender)
  const senderName = senderClient?.username || 'Yappy User'
  const senderAvatar = senderClient?.avatar || ''

  const clientMessageId = typeof payload.clientMessageId === 'string'
    ? payload.clientMessageId.trim().slice(0, 100)
    : ''

  if (clientMessageId) {
    const existing = await Message.findOne({
      conversationId: conversation._id,
      clientMessageId,
    })
    if (existing) {
      return {
        message: serializeMessage(existing),
        conversation,
        deduplicated: true,
      }
    }
  }

  const isEncrypted = Boolean(payload.isEncrypted && payload.ciphertext && payload.iv)
  const type = payload.type || 'text'
  const safeContent = isEncrypted ? '' : sanitizeText(payload.content || '', 5000)

  const attachments = Array.isArray(payload.attachments)
    ? payload.attachments.slice(0, 5).map((att) => ({
        url: String(att.url || ''),
        publicId: String(att.publicId || ''),
        name: sanitizeText(String(att.name || 'attachment'), 200),
        mimeType: String(att.mimeType || 'application/octet-stream'),
        size: Number(att.size || 0),
        resourceType: String(att.resourceType || 'file'),
        duration: Number(att.duration || 0),
        waveform: Array.isArray(att.waveform) ? att.waveform.slice(0, 80).map(Number) : [],
      }))
    : []

  if (!isEncrypted && !safeContent && attachments.length === 0) {
    throw new AppError('Message cannot be empty', 400)
  }

  const deliveredTo = []
  const now = new Date()
  for (const memberId of conversation.members) {
    if (memberId !== String(senderId) && onlineUsers?.has(memberId)) {
      deliveredTo.push({ userId: memberId, at: now })
    }
  }

  let replyTo = null
  if (payload.replyTo?.messageId) {
    replyTo = {
      messageId: String(payload.replyTo.messageId),
      senderId: String(payload.replyTo.senderId || ''),
      senderName: sanitizeText(String(payload.replyTo.senderName || ''), 80),
      preview: payload.replyTo.isEncrypted
        ? ''
        : sanitizeText(String(payload.replyTo.preview || ''), 160),
      ciphertext: payload.replyTo.ciphertext ? String(payload.replyTo.ciphertext) : '',
      iv: payload.replyTo.iv ? String(payload.replyTo.iv) : '',
      isEncrypted: Boolean(payload.replyTo.isEncrypted),
      senderPublicKeyJwk: payload.replyTo.senderPublicKeyJwk || null,
      type: String(payload.replyTo.type || 'text'),
    }
  }

  const message = await Message.create({
    conversationId: conversation._id,
    clientMessageId,
    senderId: String(senderId),
    senderName,
    senderAvatar,
    type,
    isEncrypted,
    ciphertext: isEncrypted ? String(payload.ciphertext) : '',
    iv: isEncrypted ? String(payload.iv) : '',
    encryption: isEncrypted
      ? {
          algorithm: String(payload.encryption?.algorithm || 'AES-GCM'),
          curve: String(payload.encryption?.curve || 'P-256'),
          keyVersion: Number(payload.encryption?.keyVersion || conversation.keyVersion || 1),
          senderPublicKeyJwk: payload.encryption?.senderPublicKeyJwk || null,
        }
      : { algorithm: '', curve: '', keyVersion: 1, senderPublicKeyJwk: null },
    content: safeContent,
    attachments,
    replyTo,
    forwardedFrom: payload.forwardedFrom?.messageId
      ? {
          messageId: String(payload.forwardedFrom.messageId),
          senderName: sanitizeText(String(payload.forwardedFrom.senderName || ''), 80),
        }
      : { messageId: '', senderName: '' },
    deliveredTo,
    readBy: [{ userId: String(senderId), at: now }],
  })

  for (const memberId of conversation.members) {
    if (memberId !== String(senderId)) {
      const current = conversation.unreadCounts.get(memberId) || 0
      conversation.unreadCounts.set(memberId, current + 1)
    }
  }

  const fallbackPreview = attachments.length > 0
    ? `[${type === 'voice' ? 'Voice note' : attachments[0].resourceType}]`
    : safeContent.slice(0, 120)

  conversation.lastMessage = {
    messageId: message._id.toString(),
    senderId: String(senderId),
    senderName,
    preview: isEncrypted ? '' : fallbackPreview,
    ciphertext: isEncrypted ? String(payload.ciphertext) : '',
    iv: isEncrypted ? String(payload.iv) : '',
    isEncrypted,
    senderPublicKeyJwk: isEncrypted ? payload.encryption?.senderPublicKeyJwk || null : null,
    type,
    createdAt: message.createdAt,
  }

  await conversation.save()

  const serialized = serializeMessage(message)

  if (io) {
    io.to(`conv:${conversation._id.toString()}`).emit('message:new', serialized)
    for (const memberId of conversation.members) {
      io.to(`user:${memberId}`).emit('conversation:message-notify', {
        conversationId: conversation._id.toString(),
        message: serialized,
        lastMessage: conversation.lastMessage,
        unreadCount: conversation.unreadCounts.get(memberId) || 0,
      })
    }
  }

  // Trigger Web Push notifications for offline recipients (never leaks plaintext)
  for (const memberId of conversation.members) {
    if (memberId !== String(senderId) && !onlineUsers?.has(memberId)) {
      const title = conversation.isGroup
        ? `${senderName} in ${conversation.name || 'Group'}`
        : senderName
      const body = isEncrypted
        ? 'Sent a new message'
        : fallbackPreview || 'Sent an attachment'

      sendPushToUser(memberId, {
        title,
        body,
        url: `/?chat=${conversation._id.toString()}`,
      }).catch((err) => {
        console.error('[Push] Failed to notify offline user:', err.message)
      })
    }
  }

  return { message: serialized, conversation, deduplicated: false }
}

export async function markConversationAsRead({ conversationId, userId, io }) {
  const conversation = await assertConversationMember(conversationId, userId)
  const uid = String(userId)
  const now = new Date()

  conversation.unreadCounts.set(uid, 0)
  await conversation.save()

  const unreadMsgs = await Message.find({
    conversationId: conversation._id,
    senderId: { $ne: uid },
    'readBy.userId': { $ne: uid },
  }).select('_id')

  if (unreadMsgs.length > 0) {
    const ids = unreadMsgs.map((m) => m._id)
    await Message.updateMany(
      { _id: { $in: ids } },
      { $push: { readBy: { userId: uid, at: now } } }
    )

    if (io) {
      io.to(`conv:${conversationId}`).emit('message:read-receipt', {
        conversationId,
        userId: uid,
        messageIds: ids.map((id) => id.toString()),
        at: now.toISOString(),
      })
    }
  }

  return { unreadCount: 0 }
}

export async function editExistingMessage({ messageId, userId, payload, io }) {
  if (!mongoose.isValidObjectId(messageId)) {
    throw new AppError('Invalid message ID', 400)
  }

  const message = await Message.findById(messageId)
  if (!message) {
    throw new AppError('Message not found', 404)
  }

  if (message.senderId !== String(userId)) {
    throw new AppError('Forbidden: You can only edit your own messages', 403)
  }

  if (message.deletedForEveryone) {
    throw new AppError('Cannot edit a deleted message', 400)
  }

  if (Date.now() - new Date(message.createdAt).getTime() > EDIT_WINDOW_MS) {
    throw new AppError('Edit time window (15 minutes) has expired', 400)
  }

  const isEncrypted = Boolean(payload.isEncrypted && payload.ciphertext && payload.iv)
  if (isEncrypted) {
    message.isEncrypted = true
    message.ciphertext = String(payload.ciphertext)
    message.iv = String(payload.iv)
    message.content = ''
    if (payload.encryption?.senderPublicKeyJwk) {
      message.encryption = {
        algorithm: String(payload.encryption.algorithm || 'AES-GCM'),
        curve: String(payload.encryption.curve || 'P-256'),
        keyVersion: Number(payload.encryption.keyVersion || 1),
        senderPublicKeyJwk: payload.encryption.senderPublicKeyJwk,
      }
    }
  } else {
    const safeContent = sanitizeText(payload.content || '', 5000)
    if (!safeContent) {
      throw new AppError('Edited content cannot be empty', 400)
    }
    message.isEncrypted = false
    message.content = safeContent
  }

  message.isEdited = true
  message.editedAt = new Date()
  await message.save()

  const conv = await Conversation.findById(message.conversationId)
  if (conv?.lastMessage?.messageId === message._id.toString()) {
    conv.lastMessage.ciphertext = message.ciphertext
    conv.lastMessage.iv = message.iv
    conv.lastMessage.preview = message.isEncrypted ? '' : message.content.slice(0, 120)
    conv.lastMessage.isEncrypted = message.isEncrypted
    await conv.save()
  }

  const serialized = serializeMessage(message)
  if (io) {
    io.to(`conv:${message.conversationId.toString()}`).emit('message:updated', serialized)
  }

  return serialized
}

export async function deleteExistingMessage({ messageId, userId, mode = 'me', io }) {
  if (!mongoose.isValidObjectId(messageId)) {
    throw new AppError('Invalid message ID', 400)
  }

  const message = await Message.findById(messageId)
  if (!message) {
    throw new AppError('Message not found', 404)
  }

  await assertConversationMember(message.conversationId.toString(), userId)
  const uid = String(userId)

  if (mode === 'everyone') {
    if (message.senderId !== uid) {
      throw new AppError('Only the sender can delete a message for everyone', 403)
    }

    message.deletedForEveryone = true
    message.isEncrypted = false
    message.ciphertext = ''
    message.iv = ''
    message.content = 'This message was deleted'
    message.attachments = []
    await message.save()

    const conv = await Conversation.findById(message.conversationId)
    if (conv?.lastMessage?.messageId === message._id.toString()) {
      conv.lastMessage.isEncrypted = false
      conv.lastMessage.ciphertext = ''
      conv.lastMessage.iv = ''
      conv.lastMessage.preview = 'This message was deleted'
      await conv.save()
    }

    const serialized = serializeMessage(message)
    if (io) {
      io.to(`conv:${message.conversationId.toString()}`).emit('message:deleted', {
        mode: 'everyone',
        message: serialized,
      })
    }
    return { mode: 'everyone', message: serialized }
  }

  if (!message.deletedFor.includes(uid)) {
    message.deletedFor.push(uid)
    await message.save()
  }

  return { mode: 'me', messageId: message._id.toString() }
}

export async function toggleMessageReaction({ messageId, userId, username, emoji, io }) {
  if (!mongoose.isValidObjectId(messageId)) {
    throw new AppError('Invalid message ID', 400)
  }

  const safeEmoji = sanitizeText(String(emoji || ''), 16)
  if (!safeEmoji) {
    throw new AppError('Emoji is required', 400)
  }

  const message = await Message.findById(messageId)
  if (!message) {
    throw new AppError('Message not found', 404)
  }

  await assertConversationMember(message.conversationId.toString(), userId)

  const uid = String(userId)
  const existingIdx = message.reactions.findIndex(
    (r) => r.userId === uid && r.emoji === safeEmoji
  )

  if (existingIdx >= 0) {
    message.reactions.splice(existingIdx, 1)
  } else {
    message.reactions.push({ emoji: safeEmoji, userId: uid, username: username || '' })
  }

  await message.save()
  const serialized = serializeMessage(message)

  if (io) {
    io.to(`conv:${message.conversationId.toString()}`).emit('message:reacted', {
      conversationId: message.conversationId.toString(),
      messageId: serialized.id,
      reactions: serialized.reactions,
    })
  }

  return serialized
}

export async function toggleMessagePin({ messageId, userId, io }) {
  if (!mongoose.isValidObjectId(messageId)) {
    throw new AppError('Invalid message ID', 400)
  }

  const message = await Message.findById(messageId)
  if (!message) {
    throw new AppError('Message not found', 404)
  }

  const conv = await assertConversationMember(message.conversationId.toString(), userId)
  message.isPinned = !message.isPinned
  await message.save()

  if (message.isPinned) {
    if (!conv.pinnedMessages.some((p) => p.messageId === message._id.toString())) {
      conv.pinnedMessages.push({
        messageId: message._id.toString(),
        pinnedBy: String(userId),
        pinnedAt: new Date(),
      })
    }
  } else {
    conv.pinnedMessages = conv.pinnedMessages.filter(
      (p) => p.messageId !== message._id.toString()
    )
  }
  await conv.save()

  const serialized = serializeMessage(message)
  if (io) {
    io.to(`conv:${conv._id.toString()}`).emit('message:pinned', {
      conversationId: conv._id.toString(),
      messageId: serialized.id,
      isPinned: serialized.isPinned,
      pinnedMessages: conv.pinnedMessages,
    })
  }

  return { message: serialized, pinnedMessages: conv.pinnedMessages }
}
