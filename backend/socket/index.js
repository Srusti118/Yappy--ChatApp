import { Server } from 'socket.io'
import { auth } from '../config/auth.js'
import { getAllowedOrigins } from '../config/origins.js'
import Conversation from '../models/conversationModel.js'
import Message from '../models/messageModel.js'
import { User, toClientUser } from '../models/userModel.js'
import { createSocketRateLimiter } from '../middleware/socketRateLimit.js'
import { sanitizePayload } from '../utils/sanitize.js'
import {
  assertConversationMember,
  createAndBroadcastMessage,
  deleteExistingMessage,
  editExistingMessage,
  markConversationAsRead,
  toggleMessagePin,
  toggleMessageReaction,
} from '../services/chatService.js'

export function initializeSocket(httpServer, app) {
  const allowedOrigins = getAllowedOrigins()

  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true)
        }
        return callback(new Error('Not allowed by CORS'))
      },
      credentials: true,
    },
    pingInterval: 25000,
    pingTimeout: 20000,
  })

  const onlineUsers = new Map() // userId -> Set<socketId>
  const rateLimiter = createSocketRateLimiter({ maxEvents: 60, windowMs: 10000 })

  app.set('io', io)
  app.set('onlineUsers', onlineUsers)

  // Authenticate every Socket.IO handshake using the Better Auth session cookie
  io.use(async (socket, next) => {
    try {
      const session = await auth.api.getSession({
        headers: socket.handshake.headers,
      })

      if (!session?.user) {
        return next(new Error('Unauthorized'))
      }

      socket.userId = String(session.user.id)
      socket.sessionUser = session.user
      next()
    } catch {
      next(new Error('Unauthorized'))
    }
  })

  io.on('connection', async (socket) => {
    const userId = socket.userId
    socket.join(`user:${userId}`)

    let sockets = onlineUsers.get(userId)
    const wasOffline = !sockets || sockets.size === 0
    if (!sockets) {
      sockets = new Set()
      onlineUsers.set(userId, sockets)
    }
    sockets.add(socket.id)

    try {
      // Join all conversation rooms this user belongs to
      const userConversations = await Conversation.find({ members: userId }).select('_id')
      for (const conv of userConversations) {
        socket.join(`conv:${conv._id.toString()}`)
      }

      // Mark user online in DB and broadcast presence when transitioning from offline -> online
      if (wasOffline) {
        const now = new Date()
        const userDoc = await User.findByIdAndUpdate(
          userId,
          { $set: { isOnline: true, lastSeen: now } },
          { returnDocument: 'after' }
        )
        io.emit('presence:update', {
          userId,
          isOnline: true,
          lastSeen: now.toISOString(),
        })
        if (userDoc) {
          socket.broadcast.emit('user:directory-updated', {
            user: toClientUser(userDoc),
          })
        }
      }

      // Send current online user IDs snapshot to this socket
      socket.emit('presence:online-list', {
        onlineUserIds: Array.from(onlineUsers.keys()),
      })

      // Mark messages received while offline as delivered
      const convIds = userConversations.map((c) => c._id)
      if (convIds.length > 0) {
        const undelivered = await Message.find({
          conversationId: { $in: convIds },
          senderId: { $ne: userId },
          'deliveredTo.userId': { $ne: userId },
        }).select('_id conversationId senderId')

        if (undelivered.length > 0) {
          const now = new Date()
          await Message.updateMany(
            { _id: { $in: undelivered.map((m) => m._id) } },
            { $push: { deliveredTo: { userId, at: now } } }
          )

          for (const msg of undelivered) {
            io.to(`conv:${msg.conversationId.toString()}`).emit('message:delivered-receipt', {
              conversationId: msg.conversationId.toString(),
              messageId: msg._id.toString(),
              userId,
              at: now.toISOString(),
            })
          }
        }
      }
    } catch (err) {
      console.error('[Socket] Connection setup error:', err.message)
    }

    // Helper for rate limiting + safe ack response
    function checkRateLimit(ack) {
      if (!rateLimiter.consume(userId)) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'Rate limit exceeded. Slow down.' })
        }
        return false
      }
      return true
    }

    socket.on('presence:heartbeat', () => {
      // Lightweight keepalive; avoids unnecessary DB writes on every beat
      socket.emit('presence:heartbeat-ack', { ts: Date.now() })
    })

    socket.on('conversation:join', async (rawPayload, ack) => {
      try {
        const { conversationId } = sanitizePayload(rawPayload || {})
        await assertConversationMember(conversationId, userId)
        socket.join(`conv:${conversationId}`)
        if (typeof ack === 'function') ack({ ok: true })
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message })
      }
    })

    socket.on('message:send', async (rawPayload, ack) => {
      if (!checkRateLimit(ack)) return
      try {
        const payload = sanitizePayload(rawPayload || {})
        const { conversationId, ...messageData } = payload
        const result = await createAndBroadcastMessage({
          conversationId,
          senderId: userId,
          payload: messageData,
          io,
          onlineUsers,
        })
        if (typeof ack === 'function') {
          ack({ ok: true, message: result.message, deduplicated: result.deduplicated })
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err.message || 'Failed to send message' })
        }
      }
    })

    socket.on('message:delivered', async (rawPayload) => {
      try {
        const { conversationId, messageId } = sanitizePayload(rawPayload || {})
        if (!conversationId || !messageId) return
        const now = new Date()
        const updated = await Message.findOneAndUpdate(
          {
            _id: messageId,
            conversationId,
            'deliveredTo.userId': { $ne: userId },
          },
          { $push: { deliveredTo: { userId, at: now } } },
          { returnDocument: 'after' }
        )
        if (updated) {
          io.to(`conv:${conversationId}`).emit('message:delivered-receipt', {
            conversationId,
            messageId,
            userId,
            at: now.toISOString(),
          })
        }
      } catch {
        // Ignore transient delivery errors
      }
    })

    socket.on('conversation:read', async (rawPayload, ack) => {
      try {
        const { conversationId } = sanitizePayload(rawPayload || {})
        const result = await markConversationAsRead({ conversationId, userId, io })
        if (typeof ack === 'function') ack({ ok: true, ...result })
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message })
      }
    })

    socket.on('message:edit', async (rawPayload, ack) => {
      if (!checkRateLimit(ack)) return
      try {
        const { messageId, ...rest } = sanitizePayload(rawPayload || {})
        const updated = await editExistingMessage({
          messageId,
          userId,
          payload: rest,
          io,
        })
        if (typeof ack === 'function') ack({ ok: true, message: updated })
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message })
      }
    })

    socket.on('message:delete', async (rawPayload, ack) => {
      if (!checkRateLimit(ack)) return
      try {
        const { messageId, mode } = sanitizePayload(rawPayload || {})
        const result = await deleteExistingMessage({
          messageId,
          userId,
          mode: mode === 'everyone' ? 'everyone' : 'me',
          io,
        })
        if (typeof ack === 'function') ack({ ok: true, ...result })
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message })
      }
    })

    socket.on('message:react', async (rawPayload, ack) => {
      if (!checkRateLimit(ack)) return
      try {
        const { messageId, emoji } = sanitizePayload(rawPayload || {})
        const userDoc = await User.findById(userId)
        const clientUser = toClientUser(userDoc)
        const updated = await toggleMessageReaction({
          messageId,
          userId,
          username: clientUser?.username || '',
          emoji,
          io,
        })
        if (typeof ack === 'function') ack({ ok: true, message: updated })
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message })
      }
    })

    socket.on('message:pin', async (rawPayload, ack) => {
      if (!checkRateLimit(ack)) return
      try {
        const { messageId } = sanitizePayload(rawPayload || {})
        const result = await toggleMessagePin({ messageId, userId, io })
        if (typeof ack === 'function') ack({ ok: true, ...result })
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message })
      }
    })

    // Extended presence: typing, recording voice, uploading file
    socket.on('typing:start', async (rawPayload) => {
      if (!rateLimiter.consume(`${userId}:typing`)) return
      const { conversationId, activity = 'typing', username } = sanitizePayload(rawPayload || {})
      if (!conversationId) return
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        username: username || socket.sessionUser?.username || socket.sessionUser?.name || 'Someone',
        activity,
        isTyping: true,
      })
    })

    socket.on('typing:stop', async (rawPayload) => {
      const { conversationId } = sanitizePayload(rawPayload || {})
      if (!conversationId) return
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        activity: 'typing',
        isTyping: false,
      })
    })

    // ── WebRTC Call Signaling ──
    socket.on('call:initiate', async (rawPayload, ack) => {
      if (!checkRateLimit(ack)) return
      try {
        const { callId, conversationId, targetUserId, callType = 'audio', caller } =
          sanitizePayload(rawPayload || {})

        if (!targetUserId || !callId) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Missing call target' })
          return
        }

        if (!onlineUsers.has(String(targetUserId))) {
          if (typeof ack === 'function') {
            ack({ ok: false, reason: 'offline', error: 'User is currently offline' })
          }
          return
        }

        io.to(`user:${targetUserId}`).emit('call:incoming', {
          callId,
          conversationId,
          callType,
          callerId: userId,
          caller: caller || {
            id: userId,
            username: socket.sessionUser?.username || socket.sessionUser?.name || 'User',
            avatar: socket.sessionUser?.image || '',
          },
        })

        if (typeof ack === 'function') ack({ ok: true, ringing: true })
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message })
      }
    })

    socket.on('call:accept', (rawPayload) => {
      const { callId, targetUserId, conversationId } = sanitizePayload(rawPayload || {})
      if (!targetUserId) return
      io.to(`user:${targetUserId}`).emit('call:accepted', {
        callId,
        conversationId,
        byUserId: userId,
      })
    })

    socket.on('call:reject', (rawPayload) => {
      const { callId, targetUserId, reason = 'declined' } = sanitizePayload(rawPayload || {})
      if (!targetUserId) return
      io.to(`user:${targetUserId}`).emit('call:rejected', {
        callId,
        byUserId: userId,
        reason,
      })
    })

    socket.on('call:end', (rawPayload) => {
      const { callId, targetUserId, durationSeconds = 0 } = sanitizePayload(rawPayload || {})
      if (!targetUserId) return
      io.to(`user:${targetUserId}`).emit('call:ended', {
        callId,
        byUserId: userId,
        durationSeconds,
      })
    })

    socket.on('call:offer', (rawPayload) => {
      const { callId, targetUserId, offer } = rawPayload || {}
      if (!targetUserId || !offer) return
      io.to(`user:${targetUserId}`).emit('call:offer', {
        callId,
        fromUserId: userId,
        offer,
      })
    })

    socket.on('call:answer', (rawPayload) => {
      const { callId, targetUserId, answer } = rawPayload || {}
      if (!targetUserId || !answer) return
      io.to(`user:${targetUserId}`).emit('call:answer', {
        callId,
        fromUserId: userId,
        answer,
      })
    })

    socket.on('call:ice-candidate', (rawPayload) => {
      const { callId, targetUserId, candidate } = rawPayload || {}
      if (!targetUserId || !candidate) return
      io.to(`user:${targetUserId}`).emit('call:ice-candidate', {
        callId,
        fromUserId: userId,
        candidate,
      })
    })

    socket.on('call:media-state', (rawPayload) => {
      const { callId, targetUserId, isMuted, isCameraOff, isScreenSharing } =
        sanitizePayload(rawPayload || {})
      if (!targetUserId) return
      io.to(`user:${targetUserId}`).emit('call:media-state', {
        callId,
        fromUserId: userId,
        isMuted: Boolean(isMuted),
        isCameraOff: Boolean(isCameraOff),
        isScreenSharing: Boolean(isScreenSharing),
      })
    })

    socket.on('disconnect', async () => {
      const userSockets = onlineUsers.get(userId)
      if (userSockets) {
        userSockets.delete(socket.id)
        if (userSockets.size === 0) {
          onlineUsers.delete(userId)
          rateLimiter.clear(userId)
          rateLimiter.clear(`${userId}:typing`)

          const now = new Date()
          try {
            await User.findByIdAndUpdate(userId, {
              $set: { isOnline: false, lastSeen: now },
            })
            io.emit('presence:update', {
              userId,
              isOnline: false,
              lastSeen: now.toISOString(),
            })
          } catch (err) {
            console.error('[Socket] Disconnect presence update error:', err.message)
          }
        }
      }
    })
  })

  return io
}
