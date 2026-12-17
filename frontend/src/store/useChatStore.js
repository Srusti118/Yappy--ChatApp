import { create } from 'zustand'
import { api } from '../services/api'
import { getSocket } from '../services/socket'
import { showLocalMessageNotification } from '../services/pushService'
import {
  addOfflineAction,
  cacheConversations,
  cacheMessages,
  deleteCachedConversation,
  deleteCachedMessage,
  deleteCachedMessagesByConversation,
  deleteOfflineAction,
  getCachedConversations,
  getCachedMessages,
  getOfflineActions,
} from '../utils/db'
import {
  decryptMessageObject,
  decryptWithAesGcm,
  encryptWithAesGcm,
  ensureIdentityKeys,
  resolveConversationAesKey,
} from '../services/cryptoService'

async function decryptConversationPreview(currentUserId, conv) {
  if (!conv?.lastMessage) return conv
  if (!conv.lastMessage.isEncrypted || !conv.lastMessage.ciphertext || !conv.lastMessage.iv) {
    return {
      ...conv,
      decryptedPreview: conv.lastMessage.preview || '',
    }
  }

  let overrideKey = null
  if (!conv.isGroup && conv.lastMessage.senderId !== currentUserId && conv.lastMessage.senderPublicKeyJwk) {
    overrideKey = conv.lastMessage.senderPublicKeyJwk
  }

  const aesKey = await resolveConversationAesKey(currentUserId, conv, overrideKey)
  if (!aesKey) {
    return { ...conv, decryptedPreview: 'Encrypted message' }
  }

  const res = await decryptWithAesGcm(aesKey, conv.lastMessage.ciphertext, conv.lastMessage.iv)
  return {
    ...conv,
    decryptedPreview: res.ok ? res.text : 'Encrypted message',
  }
}

function removeConversationLocally(set, conversationId) {
  set((state) => {
    const nextMessages = { ...state.messagesByConv }
    delete nextMessages[conversationId]
    return {
      conversations: state.conversations.filter((c) => c.id !== conversationId),
      activeConversationId:
        state.activeConversationId === conversationId ? null : state.activeConversationId,
      messagesByConv: nextMessages,
    }
  })
  deleteCachedConversation(conversationId).catch(() => {})
  deleteCachedMessagesByConversation(conversationId).catch(() => {})
}

function notifyIfAway({ conv, message, bodyText, currentUserId, activeConversationId }) {
  if (!message || message.senderId === currentUserId) return
  const isTabHidden = typeof document !== 'undefined' && document.hidden
  if (activeConversationId === message.conversationId && !isTabHidden) return

  const title = conv?.isGroup
    ? `${message.senderName || 'Someone'} in ${conv.name || 'Group'}`
    : message.senderName || 'yappy'

  const body =
    (bodyText && bodyText.trim()) ||
    (message.attachments?.length > 0 ? 'Sent an attachment' : 'Sent a new message')

  showLocalMessageNotification({
    messageId: message.id,
    title,
    body,
    url: `/?chat=${message.conversationId}`,
  })
}

export const useChatStore = create((set, get) => ({
  conversations: [],
  directoryUsers: [],
  activeConversationId: null,
  messagesByConv: {},
  onlineUserIds: {},
  lastSeenMap: {},
  typingByConv: {},
  loadingConversations: false,
  loadingMessages: false,
  offlineQueueCount: 0,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  toast: null,

  setOnlineStatus: (isOnline) => set({ isOnline }),
  clearToast: () => set({ toast: null }),
  showToast: (message, type = 'info') => set({ toast: { id: Date.now(), message, type } }),

  loadDirectoryUsers: async () => {
    try {
      const res = await api.listUsers('')
      const users = res.users || []
      set((state) => {
        const onlineMap = { ...state.onlineUserIds }
        for (const u of users) {
          if (u.isOnline) onlineMap[u.id] = true
        }
        return { directoryUsers: users, onlineUserIds: onlineMap }
      })
    } catch {
      // Offline or unauthenticated
    }
  },

  refreshOfflineQueueCount: async () => {
    const actions = await getOfflineActions().catch(() => [])
    set({ offlineQueueCount: actions.length })
  },

  loadConversations: async (currentUserId) => {
    if (!currentUserId) return
    set({ loadingConversations: true })

    try {
      const cached = await getCachedConversations().catch(() => [])
      if (cached.length > 0 && get().conversations.length === 0) {
        const sortedCached = [...cached].sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        )
        set({ conversations: sortedCached })
      }

      const data = await api.listConversations()
      const hydrated = await Promise.all(
        (data.conversations || []).map((c) => decryptConversationPreview(currentUserId, c))
      )

      const onlineMap = { ...get().onlineUserIds }
      const lastSeenMap = { ...get().lastSeenMap }
      for (const conv of hydrated) {
        for (const member of conv.memberProfiles || []) {
          if (member.isOnline) onlineMap[member.id] = true
          if (member.lastSeen) lastSeenMap[member.id] = member.lastSeen
        }
      }

      set({
        conversations: hydrated,
        onlineUserIds: onlineMap,
        lastSeenMap,
        loadingConversations: false,
      })
      cacheConversations(hydrated).catch(() => {})
    } catch {
      const cached = await getCachedConversations().catch(() => [])
      set({ conversations: cached, loadingConversations: false })
    }
  },

  openConversation: async (conversationId, currentUserId) => {
    set({ activeConversationId: conversationId, loadingMessages: true })
    if (!conversationId || !currentUserId) {
      set({ loadingMessages: false })
      return
    }

    // Load offline cached messages immediately for instant local-first display
    const cachedMsgs = await getCachedMessages(conversationId).catch(() => [])
    if (cachedMsgs.length > 0) {
      set((state) => ({
        messagesByConv: {
          ...state.messagesByConv,
          [conversationId]: cachedMsgs,
        },
      }))
    }

    const socket = getSocket()
    if (socket?.connected) {
      socket.emit('conversation:join', { conversationId })
      socket.emit('conversation:read', { conversationId })
    }

    try {
      const conv = get().conversations.find((c) => c.id === conversationId)
      const data = await api.getMessages(conversationId, null, 60)
      const decrypted = await Promise.all(
        (data.messages || []).map((m) => decryptMessageObject(currentUserId, conv, m))
      )

      // Preserve any queued offline messages for this conversation
      const existingQueued = (get().messagesByConv[conversationId] || []).filter(
        (m) => m.localStatus === 'queued' || m.localStatus === 'sending'
      )
      const merged = [...decrypted]
      for (const qm of existingQueued) {
        if (!merged.some((m) => m.clientMessageId && m.clientMessageId === qm.clientMessageId)) {
          merged.push(qm)
        }
      }

      set((state) => ({
        messagesByConv: {
          ...state.messagesByConv,
          [conversationId]: merged,
        },
        conversations: state.conversations.map((c) =>
          c.id === conversationId ? { ...c, unreadCount: 0 } : c
        ),
        loadingMessages: false,
      }))

      cacheMessages(decrypted).catch(() => {})
      api.markConversationRead(conversationId).catch(() => {})
    } catch {
      set({ loadingMessages: false })
    }
  },

  upsertConversation: async (conv, currentUserId) => {
    const withPreview = await decryptConversationPreview(currentUserId, conv)
    set((state) => {
      const exists = state.conversations.some((c) => c.id === withPreview.id)
      const next = exists
        ? state.conversations.map((c) => (c.id === withPreview.id ? { ...c, ...withPreview } : c))
        : [withPreview, ...state.conversations]
      next.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      return { conversations: next }
    })
    cacheConversations([withPreview]).catch(() => {})
  },

  sendMessage: async ({
    conversationId,
    currentUser,
    text = '',
    attachments = [],
    type = 'text',
    replyTo = null,
    forwardedFrom = null,
  }) => {
    const conv = get().conversations.find((c) => c.id === conversationId)
    if (!conv || !currentUser) return

    const clientMessageId =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

    // Ensure our identity keys exist and resolve conversation AES-GCM-256 key
    const identity = await ensureIdentityKeys(currentUser.id)
    let aesKey = await resolveConversationAesKey(currentUser.id, conv)

    // If 1:1 peer key wasn't in our local sidebar cache yet, refresh peer profile once
    if (!aesKey && !conv.isGroup) {
      const peer = (conv.memberProfiles || []).find((m) => m.id !== currentUser.id)
      if (peer) {
        try {
          const fresh = await api.getUserById(peer.id)
          if (fresh?.user?.publicKeyJwk) {
            aesKey = await resolveConversationAesKey(
              currentUser.id,
              conv,
              fresh.user.publicKeyJwk
            )
          }
        } catch {
          // Offline or unavailable
        }
      }
    }

    let payload = {
      clientMessageId,
      type,
      attachments,
      forwardedFrom,
    }

    if (replyTo) {
      if (aesKey && replyTo.decryptedText) {
        const encReply = await encryptWithAesGcm(aesKey, replyTo.decryptedText.slice(0, 140))
        payload.replyTo = {
          messageId: replyTo.id,
          senderId: replyTo.senderId,
          senderName: replyTo.senderName,
          isEncrypted: true,
          ciphertext: encReply.ciphertext,
          iv: encReply.iv,
          senderPublicKeyJwk: identity?.publicKeyJwk || null,
          type: replyTo.type,
        }
      } else {
        payload.replyTo = {
          messageId: replyTo.id,
          senderId: replyTo.senderId,
          senderName: replyTo.senderName,
          preview: (replyTo.decryptedText || replyTo.content || '').slice(0, 140),
          isEncrypted: false,
          type: replyTo.type,
        }
      }
    }

    const bodyText = text || (attachments.length > 0 ? '' : '')
    if (aesKey && bodyText) {
      const encrypted = await encryptWithAesGcm(aesKey, bodyText)
      payload = {
        ...payload,
        isEncrypted: true,
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        encryption: {
          algorithm: 'AES-GCM',
          curve: 'P-256',
          keyVersion: conv.keyVersion || 1,
          senderPublicKeyJwk: identity?.publicKeyJwk || null,
        },
        content: '',
      }
    } else {
      payload = {
        ...payload,
        isEncrypted: false,
        content: bodyText,
      }
    }

    const optimisticMsg = {
      id: clientMessageId,
      clientMessageId,
      conversationId,
      senderId: currentUser.id,
      senderName: currentUser.username,
      senderAvatar: currentUser.avatar || '',
      ...payload,
      decryptedText: bodyText,
      replyTo: replyTo
        ? {
            ...payload.replyTo,
            decryptedPreview: replyTo.decryptedText || replyTo.content || '',
          }
        : null,
      reactions: [],
      deliveredTo: [],
      readBy: [{ userId: currentUser.id, at: new Date().toISOString() }],
      createdAt: new Date().toISOString(),
      localStatus: navigator.onLine ? 'sending' : 'queued',
    }

    set((state) => ({
      messagesByConv: {
        ...state.messagesByConv,
        [conversationId]: [...(state.messagesByConv[conversationId] || []), optimisticMsg],
      },
    }))

    const socket = getSocket()
    if (navigator.onLine && socket?.connected) {
      return new Promise((resolve) => {
        socket.emit('message:send', { conversationId, ...payload }, async (ack) => {
          if (ack?.ok && ack.message) {
            const dec = await decryptMessageObject(currentUser.id, conv, ack.message)
            set((state) => ({
              messagesByConv: {
                ...state.messagesByConv,
                [conversationId]: (state.messagesByConv[conversationId] || []).map((m) =>
                  m.clientMessageId === clientMessageId ? { ...dec, localStatus: 'sent' } : m
                ),
              },
            }))
            cacheMessages([dec]).catch(() => {})
            resolve(dec)
          } else {
            // Queue into IndexedDB if socket send failed
            await addOfflineAction({
              type: 'send-message',
              conversationId,
              clientMessageId,
              payload,
              createdAt: new Date().toISOString(),
            })
            await get().refreshOfflineQueueCount()
            set((state) => ({
              messagesByConv: {
                ...state.messagesByConv,
                [conversationId]: (state.messagesByConv[conversationId] || []).map((m) =>
                  m.clientMessageId === clientMessageId ? { ...m, localStatus: 'queued' } : m
                ),
              },
            }))
            resolve(optimisticMsg)
          }
        })
      })
    }

    // Offline-first queue in IndexedDB + Background Sync registration
    await addOfflineAction({
      type: 'send-message',
      conversationId,
      clientMessageId,
      payload,
      createdAt: new Date().toISOString(),
    })
    await get().refreshOfflineQueueCount()

    if ('serviceWorker' in navigator && 'SyncManager' in window) {
      navigator.serviceWorker.ready
        .then((reg) => reg.sync.register('yappy-sync-messages'))
        .catch(() => {})
    }

    return optimisticMsg
  },

  flushOfflineQueue: async (currentUserId) => {
    if (!navigator.onLine || !currentUserId) return
    const actions = await getOfflineActions().catch(() => [])
    if (actions.length === 0) return

    for (const action of actions) {
      if (action.type !== 'send-message') continue
      try {
        const res = await api.sendMessageRest(action.conversationId, action.payload)
        await deleteOfflineAction(action.id)

        if (res?.message) {
          const conv = get().conversations.find((c) => c.id === action.conversationId)
          const dec = await decryptMessageObject(currentUserId, conv, res.message)
          set((state) => {
            const list = state.messagesByConv[action.conversationId] || []
            const exists = list.some((m) => m.clientMessageId === action.clientMessageId)
            const nextList = exists
              ? list.map((m) =>
                  m.clientMessageId === action.clientMessageId ? { ...dec, localStatus: 'sent' } : m
                )
              : [...list, dec]
            return {
              messagesByConv: {
                ...state.messagesByConv,
                [action.conversationId]: nextList,
              },
            }
          })
          cacheMessages([dec]).catch(() => {})
        }
      } catch {
        // Keep in queue for next retry
      }
    }
    await get().refreshOfflineQueueCount()
  },

  editMessage: async (conversationId, messageId, newText, currentUser) => {
    const conv = get().conversations.find((c) => c.id === conversationId)
    const identity = await ensureIdentityKeys(currentUser.id)
    const aesKey = await resolveConversationAesKey(currentUser.id, conv)

    let payload
    if (aesKey) {
      const enc = await encryptWithAesGcm(aesKey, newText)
      payload = {
        isEncrypted: true,
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        encryption: {
          algorithm: 'AES-GCM',
          curve: 'P-256',
          keyVersion: conv?.keyVersion || 1,
          senderPublicKeyJwk: identity?.publicKeyJwk || null,
        },
      }
    } else {
      payload = { isEncrypted: false, content: newText }
    }

    const socket = getSocket()
    if (socket?.connected) {
      socket.emit('message:edit', { messageId, ...payload }, (ack) => {
        if (!ack?.ok && ack?.error) {
          get().showToast(ack.error, 'error')
        }
      })
    } else {
      const res = await api.editMessageRest(messageId, payload)
      if (res?.message) {
        const dec = await decryptMessageObject(currentUser.id, conv, res.message)
        set((state) => ({
          messagesByConv: {
            ...state.messagesByConv,
            [conversationId]: (state.messagesByConv[conversationId] || []).map((m) =>
              m.id === messageId ? dec : m
            ),
          },
        }))
      }
    }
  },

  deleteMessage: async (conversationId, messageId, mode = 'me') => {
    const socket = getSocket()
    if (mode === 'me') {
      set((state) => ({
        messagesByConv: {
          ...state.messagesByConv,
          [conversationId]: (state.messagesByConv[conversationId] || []).filter(
            (m) => m.id !== messageId
          ),
        },
      }))
      deleteCachedMessage(messageId).catch(() => {})
    }

    if (socket?.connected) {
      socket.emit('message:delete', { messageId, mode }, (ack) => {
        if (!ack?.ok && ack?.error) {
          get().showToast(ack.error, 'error')
        }
      })
    } else {
      await api.deleteMessageRest(messageId, mode)
    }
  },

  deleteConversation: async (conversationId) => {
    await api.deleteConversation(conversationId)
    removeConversationLocally(set, conversationId)
  },

  toggleReaction: async (messageId, emoji) => {
    const socket = getSocket()
    if (socket?.connected) {
      socket.emit('message:react', { messageId, emoji })
    } else {
      await api.reactMessageRest(messageId, emoji)
    }
  },

  togglePin: async (messageId) => {
    const socket = getSocket()
    if (socket?.connected) {
      socket.emit('message:pin', { messageId })
    } else {
      await api.pinMessageRest(messageId)
    }
  },

  bindSocketListeners: (socket, currentUser) => {
    if (!socket || !currentUser) return () => {}

    const onOnlineList = ({ onlineUserIds }) => {
      const map = {}
      for (const id of onlineUserIds || []) map[id] = true
      set({ onlineUserIds: map })
    }

    const onPresenceUpdate = ({ userId, isOnline, lastSeen }) => {
      set((state) => ({
        onlineUserIds: { ...state.onlineUserIds, [userId]: isOnline },
        lastSeenMap: lastSeen ? { ...state.lastSeenMap, [userId]: lastSeen } : state.lastSeenMap,
      }))
    }

    const onNewMessage = async (rawMsg) => {
      const conv = get().conversations.find((c) => c.id === rawMsg.conversationId)
      const dec = await decryptMessageObject(currentUser.id, conv, rawMsg)

      set((state) => {
        const list = state.messagesByConv[rawMsg.conversationId] || []
        const matchedIdx = list.findIndex(
          (m) =>
            m.id === dec.id ||
            (dec.clientMessageId && m.clientMessageId === dec.clientMessageId)
        )
        const nextList =
          matchedIdx >= 0
            ? list.map((m, idx) => (idx === matchedIdx ? { ...dec, localStatus: 'sent' } : m))
            : [...list, dec]

        return {
          messagesByConv: {
            ...state.messagesByConv,
            [rawMsg.conversationId]: nextList,
          },
        }
      })

      cacheMessages([dec]).catch(() => {})

      if (rawMsg.senderId !== currentUser.id) {
        if (get().activeConversationId === rawMsg.conversationId) {
          socket.emit('conversation:read', { conversationId: rawMsg.conversationId })
        } else {
          socket.emit('message:delivered', {
            conversationId: rawMsg.conversationId,
            messageId: rawMsg.id,
          })
        }

        notifyIfAway({
          conv,
          message: dec,
          bodyText: dec.decryptedText,
          currentUserId: currentUser.id,
          activeConversationId: get().activeConversationId,
        })
      }
    }

    const onConversationMessageNotify = async ({
      conversationId,
      message,
      lastMessage,
      unreadCount,
    }) => {
      const conv = get().conversations.find((c) => c.id === conversationId)
      if (!conv) {
        get().loadConversations(currentUser.id)
        return
      }
      const updated = await decryptConversationPreview(currentUser.id, {
        ...conv,
        lastMessage,
        updatedAt: message?.createdAt || new Date().toISOString(),
        unreadCount: get().activeConversationId === conversationId ? 0 : unreadCount,
      })

      set((state) => {
        const next = state.conversations.map((c) => (c.id === conversationId ? updated : c))
        next.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        return { conversations: next }
      })

      if (message?.senderId && message.senderId !== currentUser.id) {
        notifyIfAway({
          conv: updated,
          message: { ...message, conversationId },
          bodyText: updated.decryptedPreview,
          currentUserId: currentUser.id,
          activeConversationId: get().activeConversationId,
        })
      }
    }

    const onDeliveredReceipt = ({ conversationId, messageId, userId, at }) => {
      set((state) => ({
        messagesByConv: {
          ...state.messagesByConv,
          [conversationId]: (state.messagesByConv[conversationId] || []).map((m) => {
            if (m.id !== messageId) return m
            const deliveredTo = m.deliveredTo || []
            if (deliveredTo.some((d) => d.userId === userId)) return m
            return { ...m, deliveredTo: [...deliveredTo, { userId, at }] }
          }),
        },
      }))
    }

    const onReadReceipt = ({ conversationId, userId, messageIds, at }) => {
      const idSet = new Set(messageIds || [])
      set((state) => ({
        messagesByConv: {
          ...state.messagesByConv,
          [conversationId]: (state.messagesByConv[conversationId] || []).map((m) => {
            if (!idSet.has(m.id)) return m
            const readBy = m.readBy || []
            if (readBy.some((r) => r.userId === userId)) return m
            return { ...m, readBy: [...readBy, { userId, at }] }
          }),
        },
      }))
    }

    const onMessageUpdated = async (rawMsg) => {
      const conv = get().conversations.find((c) => c.id === rawMsg.conversationId)
      const dec = await decryptMessageObject(currentUser.id, conv, rawMsg)
      set((state) => ({
        messagesByConv: {
          ...state.messagesByConv,
          [rawMsg.conversationId]: (state.messagesByConv[rawMsg.conversationId] || []).map((m) =>
            m.id === dec.id ? dec : m
          ),
        },
      }))
      cacheMessages([dec]).catch(() => {})
    }

    const onMessageDeleted = ({ mode, message }) => {
      if (mode === 'everyone' && message) {
        set((state) => ({
          messagesByConv: {
            ...state.messagesByConv,
            [message.conversationId]: (state.messagesByConv[message.conversationId] || []).map((m) =>
              m.id === message.id
                ? { ...message, decryptedText: 'This message was deleted' }
                : m
            ),
          },
        }))
      }
    }

    const onMessageReacted = ({ conversationId, messageId, reactions }) => {
      set((state) => ({
        messagesByConv: {
          ...state.messagesByConv,
          [conversationId]: (state.messagesByConv[conversationId] || []).map((m) =>
            m.id === messageId ? { ...m, reactions } : m
          ),
        },
      }))
    }

    const onMessagePinned = ({ conversationId, messageId, isPinned, pinnedMessages }) => {
      set((state) => ({
        messagesByConv: {
          ...state.messagesByConv,
          [conversationId]: (state.messagesByConv[conversationId] || []).map((m) =>
            m.id === messageId ? { ...m, isPinned } : m
          ),
        },
        conversations: state.conversations.map((c) =>
          c.id === conversationId ? { ...c, pinnedMessages } : c
        ),
      }))
    }

    const onTypingUpdate = ({ conversationId, userId, username, activity, isTyping }) => {
      if (userId === currentUser.id) return
      set((state) => {
        const current = state.typingByConv[conversationId] || []
        const filtered = current.filter((item) => item.userId !== userId)
        const next = isTyping
          ? [...filtered, { userId, username, activity: activity || 'typing' }]
          : filtered
        return {
          typingByConv: {
            ...state.typingByConv,
            [conversationId]: next,
          },
        }
      })
    }

    const onConversationCreated = (conv) => {
      get().upsertConversation(conv, currentUser.id)
      socket.emit('conversation:join', { conversationId: conv.id })
    }

    const onConversationUpdated = (conv) => {
      get().upsertConversation(conv, currentUser.id)
    }

    const onConversationRemoved = ({ conversationId }) => {
      removeConversationLocally(set, conversationId)
    }

    const onUserKeyUpdated = ({ userId, publicKeyJwk, keyFingerprint }) => {
      set((state) => ({
        conversations: state.conversations.map((c) => ({
          ...c,
          memberProfiles: (c.memberProfiles || []).map((m) =>
            m.id === userId ? { ...m, publicKeyJwk, keyFingerprint } : m
          ),
        })),
        directoryUsers: state.directoryUsers.map((u) =>
          u.id === userId ? { ...u, publicKeyJwk, keyFingerprint } : u
        ),
      }))
    }

    const onDirectoryUpdated = ({ user }) => {
      if (!user || user.id === currentUser.id) return
      set((state) => {
        const exists = state.directoryUsers.some((u) => u.id === user.id)
        const nextUsers = exists
          ? state.directoryUsers.map((u) => (u.id === user.id ? { ...u, ...user } : u))
          : [user, ...state.directoryUsers]
        return {
          directoryUsers: nextUsers,
          onlineUserIds: user.isOnline
            ? { ...state.onlineUserIds, [user.id]: true }
            : state.onlineUserIds,
          conversations: state.conversations.map((c) => ({
            ...c,
            memberProfiles: (c.memberProfiles || []).map((m) =>
              m.id === user.id ? { ...m, ...user } : m
            ),
          })),
        }
      })
    }

    socket.on('presence:online-list', onOnlineList)
    socket.on('presence:update', onPresenceUpdate)
    socket.on('message:new', onNewMessage)
    socket.on('conversation:message-notify', onConversationMessageNotify)
    socket.on('message:delivered-receipt', onDeliveredReceipt)
    socket.on('message:read-receipt', onReadReceipt)
    socket.on('message:updated', onMessageUpdated)
    socket.on('message:deleted', onMessageDeleted)
    socket.on('message:reacted', onMessageReacted)
    socket.on('message:pinned', onMessagePinned)
    socket.on('typing:update', onTypingUpdate)
    socket.on('conversation:created', onConversationCreated)
    socket.on('conversation:updated', onConversationUpdated)
    socket.on('conversation:removed', onConversationRemoved)
    socket.on('user:key-updated', onUserKeyUpdated)
    socket.on('user:directory-updated', onDirectoryUpdated)

    return () => {
      socket.off('presence:online-list', onOnlineList)
      socket.off('presence:update', onPresenceUpdate)
      socket.off('message:new', onNewMessage)
      socket.off('conversation:message-notify', onConversationMessageNotify)
      socket.off('message:delivered-receipt', onDeliveredReceipt)
      socket.off('message:read-receipt', onReadReceipt)
      socket.off('message:updated', onMessageUpdated)
      socket.off('message:deleted', onMessageDeleted)
      socket.off('message:reacted', onMessageReacted)
      socket.off('message:pinned', onMessagePinned)
      socket.off('typing:update', onTypingUpdate)
      socket.off('conversation:created', onConversationCreated)
      socket.off('conversation:updated', onConversationUpdated)
      socket.off('conversation:removed', onConversationRemoved)
      socket.off('user:key-updated', onUserKeyUpdated)
      socket.off('user:directory-updated', onDirectoryUpdated)
    }
  },
}))
