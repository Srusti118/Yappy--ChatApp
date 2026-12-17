import { z } from 'zod'
import mongoose from 'mongoose'
import Conversation from '../models/conversationModel.js'
import Message from '../models/messageModel.js'
import { User } from '../models/userModel.js'
import AppError from '../utils/AppError.js'
import {
  assertConversationMember,
  hydrateConversations,
} from '../services/chatService.js'

export const directConversationSchema = z.object({
  targetUserId: z.string().min(1),
})

export const createGroupSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(240).optional(),
  avatar: z.string().max(1000).optional(),
  memberIds: z.array(z.string().min(1)).min(1),
  encryptedGroupKeys: z
    .array(
      z.object({
        userId: z.string().min(1),
        wrappedKey: z.string().min(1),
        iv: z.string().min(1),
        senderPublicKeyJwk: z.record(z.string(), z.unknown()),
        keyVersion: z.number().optional(),
      })
    )
    .optional(),
})

export const updateGroupSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(240).optional(),
  avatar: z.string().max(1000).optional(),
})

export const addMembersSchema = z.object({
  memberIds: z.array(z.string().min(1)).min(1),
  encryptedGroupKeys: z
    .array(
      z.object({
        userId: z.string().min(1),
        wrappedKey: z.string().min(1),
        iv: z.string().min(1),
        senderPublicKeyJwk: z.record(z.string(), z.unknown()),
        keyVersion: z.number().optional(),
      })
    )
    .optional(),
})

export const toggleAdminSchema = z.object({
  memberId: z.string().min(1),
  isAdmin: z.boolean(),
})

export async function listConversations(req, res) {
  const conversations = await Conversation.find({
    members: String(req.userId),
  }).sort({ updatedAt: -1 })

  const hydrated = await hydrateConversations(conversations, req.userId)
  res.json({ conversations: hydrated })
}

export async function getOrCreateDirectConversation(req, res) {
  const { targetUserId } = req.body
  const userId = String(req.userId)

  if (!mongoose.isValidObjectId(targetUserId)) {
    throw new AppError('Invalid target user ID', 400)
  }

  const targetUser = await User.findById(targetUserId)
  if (!targetUser) {
    throw new AppError('Target user not found', 404)
  }

  const sortedPair = [userId, String(targetUserId)].sort()
  const directKey = sortedPair.join(':')
  const members = Array.from(new Set([userId, String(targetUserId)]))

  let conversation = await Conversation.findOne({ isGroup: false, directKey })

  if (!conversation) {
    conversation = await Conversation.create({
      isGroup: false,
      directKey,
      members,
      admins: [],
      createdBy: userId,
    })

    const io = req.app.get('io')
    if (io) {
      const [hydrated] = await hydrateConversations([conversation], targetUserId)
      io.to(`user:${targetUserId}`).emit('conversation:created', hydrated)
    }
  }

  const [hydrated] = await hydrateConversations([conversation], userId)
  res.status(200).json({ conversation: hydrated })
}

export async function createGroupConversation(req, res) {
  const { name, description = '', avatar = '', memberIds, encryptedGroupKeys = [] } = req.body
  const userId = String(req.userId)

  const uniqueMembers = Array.from(new Set([userId, ...memberIds.map(String)]))
  if (uniqueMembers.length < 2) {
    throw new AppError('Group must have at least 2 members', 400)
  }

  const conversation = await Conversation.create({
    isGroup: true,
    name,
    description,
    avatar,
    members: uniqueMembers,
    admins: [userId],
    createdBy: userId,
    encryptedGroupKeys,
    keyVersion: 1,
  })

  const io = req.app.get('io')
  if (io) {
    for (const memberId of uniqueMembers) {
      const [hydrated] = await hydrateConversations([conversation], memberId)
      io.to(`user:${memberId}`).emit('conversation:created', hydrated)
      io.in(`user:${memberId}`).socketsJoin(`conv:${conversation._id.toString()}`)
    }
  }

  const [hydrated] = await hydrateConversations([conversation], userId)
  res.status(201).json({ conversation: hydrated })
}

export async function getConversationById(req, res) {
  const conversation = await assertConversationMember(req.params.id, req.userId)
  const [hydrated] = await hydrateConversations([conversation], req.userId)
  res.json({ conversation: hydrated })
}

export async function updateGroupConversation(req, res) {
  const conversation = await assertConversationMember(req.params.id, req.userId)
  if (!conversation.isGroup) {
    throw new AppError('Cannot update metadata for a direct conversation', 400)
  }
  if (!conversation.admins.includes(String(req.userId))) {
    throw new AppError('Forbidden: Only group admins can update group details', 403)
  }

  const { name, description, avatar } = req.body
  if (name !== undefined) conversation.name = name
  if (description !== undefined) conversation.description = description
  if (avatar !== undefined) conversation.avatar = avatar
  await conversation.save()

  const io = req.app.get('io')
  if (io) {
    for (const memberId of conversation.members) {
      const [hydrated] = await hydrateConversations([conversation], memberId)
      io.to(`user:${memberId}`).emit('conversation:updated', hydrated)
    }
  }

  const [hydrated] = await hydrateConversations([conversation], req.userId)
  res.json({ conversation: hydrated })
}

export async function addGroupMembers(req, res) {
  const conversation = await assertConversationMember(req.params.id, req.userId)
  if (!conversation.isGroup) {
    throw new AppError('Cannot add members to a direct conversation', 400)
  }
  if (!conversation.admins.includes(String(req.userId))) {
    throw new AppError('Forbidden: Only group admins can add members', 403)
  }

  const { memberIds, encryptedGroupKeys = [] } = req.body
  const nextMembers = Array.from(new Set([...conversation.members, ...memberIds.map(String)]))
  conversation.members = nextMembers

  for (const keyEntry of encryptedGroupKeys) {
    const idx = conversation.encryptedGroupKeys.findIndex((k) => k.userId === keyEntry.userId)
    if (idx >= 0) {
      conversation.encryptedGroupKeys[idx] = keyEntry
    } else {
      conversation.encryptedGroupKeys.push(keyEntry)
    }
  }

  await conversation.save()

  const io = req.app.get('io')
  if (io) {
    for (const memberId of conversation.members) {
      io.in(`user:${memberId}`).socketsJoin(`conv:${conversation._id.toString()}`)
      const [hydrated] = await hydrateConversations([conversation], memberId)
      io.to(`user:${memberId}`).emit('conversation:updated', hydrated)
    }
  }

  const [hydrated] = await hydrateConversations([conversation], req.userId)
  res.json({ conversation: hydrated })
}

export async function removeGroupMember(req, res) {
  const conversation = await assertConversationMember(req.params.id, req.userId)
  if (!conversation.isGroup) {
    throw new AppError('Cannot remove members from a direct conversation', 400)
  }

  const requesterId = String(req.userId)
  const targetMemberId = String(req.params.memberId)

  if (requesterId !== targetMemberId && !conversation.admins.includes(requesterId)) {
    throw new AppError('Forbidden: Only group admins can remove other members', 403)
  }

  conversation.members = conversation.members.filter((id) => id !== targetMemberId)
  conversation.admins = conversation.admins.filter((id) => id !== targetMemberId)
  conversation.encryptedGroupKeys = conversation.encryptedGroupKeys.filter(
    (k) => k.userId !== targetMemberId
  )

  if (conversation.admins.length === 0 && conversation.members.length > 0) {
    conversation.admins = [conversation.members[0]]
  }

  await conversation.save()

  const io = req.app.get('io')
  if (io) {
    io.to(`user:${targetMemberId}`).emit('conversation:removed', {
      conversationId: conversation._id.toString(),
    })
    io.in(`user:${targetMemberId}`).socketsLeave(`conv:${conversation._id.toString()}`)

    for (const memberId of conversation.members) {
      const [hydrated] = await hydrateConversations([conversation], memberId)
      io.to(`user:${memberId}`).emit('conversation:updated', hydrated)
    }
  }

  const [hydrated] = await hydrateConversations([conversation], req.userId)
  res.json({ conversation: hydrated })
}

export async function toggleGroupAdmin(req, res) {
  const conversation = await assertConversationMember(req.params.id, req.userId)
  if (!conversation.isGroup) {
    throw new AppError('Not a group conversation', 400)
  }
  if (!conversation.admins.includes(String(req.userId))) {
    throw new AppError('Forbidden: Only group admins can manage admin roles', 403)
  }

  const { memberId, isAdmin } = req.body
  if (!conversation.members.includes(memberId)) {
    throw new AppError('User is not a member of this group', 400)
  }

  if (isAdmin) {
    if (!conversation.admins.includes(memberId)) {
      conversation.admins.push(memberId)
    }
  } else {
    if (conversation.admins.length <= 1 && conversation.admins.includes(memberId)) {
      throw new AppError('Group must have at least one admin', 400)
    }
    conversation.admins = conversation.admins.filter((id) => id !== memberId)
  }

  await conversation.save()

  const io = req.app.get('io')
  if (io) {
    for (const id of conversation.members) {
      const [hydrated] = await hydrateConversations([conversation], id)
      io.to(`user:${id}`).emit('conversation:updated', hydrated)
    }
  }

  const [hydrated] = await hydrateConversations([conversation], req.userId)
  res.json({ conversation: hydrated })
}

export async function deleteConversation(req, res) {
  const conversation = await assertConversationMember(req.params.id, req.userId)
  const requesterId = String(req.userId)

  if (conversation.isGroup && !conversation.admins.includes(requesterId)) {
    throw new AppError('Forbidden: Only group admins can delete this group chat', 403)
  }

  const conversationId = conversation._id.toString()
  const memberIds = [...conversation.members]

  await Message.deleteMany({ conversationId: conversation._id })
  await Conversation.deleteOne({ _id: conversation._id })

  const io = req.app.get('io')
  if (io) {
    for (const memberId of memberIds) {
      io.to(`user:${memberId}`).emit('conversation:removed', { conversationId })
      io.in(`user:${memberId}`).socketsLeave(`conv:${conversationId}`)
    }
  }

  res.json({ deleted: true, conversationId })
}
