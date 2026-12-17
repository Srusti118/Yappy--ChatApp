import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  SquarePen,
  Search,
  Settings,
  ArrowLeft,
  Phone,
  Video,
  Info,
  Plus,
  Smile,
  Send,
  Mic,
  Lock,
  Pin,
  X,
  WifiOff,
  RefreshCw,
  Sun,
  Moon,
  History,
  Forward,
  FileText,
  UserPlus,
  Users,
  MessageSquare,
  Copy,
  Check,
  Share2,
} from 'lucide-react'
import { useContext } from 'react'
import ThemeContext from '../context/ThemeContext'
import { useAuth } from '../context/AuthContext'
import { api } from '../services/api'
import { connectSocket, getSocket } from '../services/socket'
import { subscribeUserToPush } from '../services/pushService'
import { useChatStore } from '../store/useChatStore'
import { useCallStore } from '../store/useCallStore'
import { YappyLogo } from '../components/YappyLogo'
import { Avatar } from '../components/Avatar'
import { MessageBubble } from '../components/MessageBubble'
import { VoiceRecorder } from '../components/VoiceRecorder'
import { NewChatModal } from '../components/NewChatModal'
import { ChatInfoDrawer } from '../components/ChatInfoDrawer'
import { CallOverlay } from '../components/CallOverlay'

const EMOJI_PALETTE = [
  '😀', '😂', '🥹', '😍', '🥳', '😎', '🤔', '🙌',
  '👍', '❤️', '🔥', '✨', '🎉', '🙏', '💯', '🚀',
]

function formatSidebarTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function formatDateDivider(iso) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatLastSeen(iso) {
  if (!iso) return 'Offline'
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (diffMin < 1) return 'Last seen just now'
  if (diffMin < 60) return `Last seen ${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `Last seen ${diffHr}h ago`
  return `Last seen ${new Date(iso).toLocaleDateString()}`
}

export default function ChatPage() {
  const { currentUser } = useAuth()
  const { theme, setTheme } = useContext(ThemeContext)
  const [searchParams, setSearchParams] = useSearchParams()

  const {
    conversations,
    directoryUsers,
    activeConversationId,
    messagesByConv,
    onlineUserIds,
    lastSeenMap,
    typingByConv,
    offlineQueueCount,
    isOnline,
    toast,
    clearToast,
    setOnlineStatus,
    refreshOfflineQueueCount,
    loadConversations,
    loadDirectoryUsers,
    upsertConversation,
    openConversation,
    sendMessage,
    flushOfflineQueue,
    editMessage,
    deleteMessage,
    toggleReaction,
    togglePin,
    bindSocketListeners,
    showToast,
  } = useChatStore()

  const {
    startCall,
    bindCallSocketListeners,
    loadCallHistory,
    callHistory,
    clearAllCallHistory,
  } = useCallStore()

  const [sidebarTab, setSidebarTab] = useState('chats') // 'chats' | 'people'
  const [sidebarQuery, setSidebarQuery] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteCopied, setInviteCopied] = useState(false)
  const [chatSearchOpen, setChatSearchOpen] = useState(false)
  const [chatSearchQuery, setChatSearchQuery] = useState('')
  const [text, setText] = useState('')
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [isRecordingVoice, setIsRecordingVoice] = useState(false)
  const [replyTarget, setReplyTarget] = useState(null)
  const [editTarget, setEditTarget] = useState(null)
  const [forwardTarget, setForwardTarget] = useState(null)
  const [pendingAttachments, setPendingAttachments] = useState([])
  const [uploadProgress, setUploadProgress] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [callHistoryOpen, setCallHistoryOpen] = useState(false)
  const [lightboxMedia, setLightboxMedia] = useState(null)

  const fileInputRef = useRef(null)
  const messagesEndRef = useRef(null)
  const typingTimeoutRef = useRef(null)

  // Connect Socket.IO, load conversations & people directory, process pending invite
  useEffect(() => {
    if (!currentUser?.id) return

    loadConversations(currentUser.id)
    loadDirectoryUsers()
    refreshOfflineQueueCount()
    loadCallHistory()
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      subscribeUserToPush().catch(() => {})
    }

    // Auto-connect invited user to the person who invited them
    try {
      const rawInvite = sessionStorage.getItem('yappy_pending_invite')
      if (rawInvite) {
        sessionStorage.removeItem('yappy_pending_invite')
        const parsed = JSON.parse(rawInvite)
        if (parsed?.inviterId && parsed.inviterId !== currentUser.id) {
          api
            .createDirectConversation(parsed.inviterId)
            .then(async (res) => {
              if (res?.conversation) {
                await upsertConversation(res.conversation, currentUser.id)
                await openConversation(res.conversation.id, currentUser.id)
              }
            })
            .catch(() => {})
        }
      }
    } catch {
      // Ignore storage parse issues
    }

    const socket = connectSocket()
    const unbindChat = bindSocketListeners(socket, currentUser)
    const unbindCalls = bindCallSocketListeners(socket)

    const onSocketConnect = () => {
      flushOfflineQueue(currentUser.id)
    }
    socket.on('connect', onSocketConnect)

    const handleOnline = () => {
      setOnlineStatus(true)
      flushOfflineQueue(currentUser.id)
      loadConversations(currentUser.id)
    }
    const handleOffline = () => {
      setOnlineStatus(false)
    }
    const handleSwMessage = (event) => {
      if (event.data?.type === 'FLUSH_OFFLINE_QUEUE') {
        flushOfflineQueue(currentUser.id)
      }
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    navigator.serviceWorker?.addEventListener('message', handleSwMessage)

    return () => {
      socket.off('connect', onSocketConnect)
      unbindChat()
      unbindCalls()
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      navigator.serviceWorker?.removeEventListener('message', handleSwMessage)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id])

  // Open conversation from push notification query (?chat=...)
  useEffect(() => {
    const chatParam = searchParams.get('chat')
    if (chatParam && currentUser?.id && conversations.some((c) => c.id === chatParam)) {
      openConversation(chatParam, currentUser.id)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, conversations, currentUser?.id, openConversation, setSearchParams])

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(clearToast, 3500)
    return () => clearTimeout(t)
  }, [toast, clearToast])

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  )

  const activeMessages = useMemo(
    () => (activeConversationId ? messagesByConv[activeConversationId] || [] : []),
    [messagesByConv, activeConversationId]
  )

  const filteredMessages = useMemo(() => {
    if (!chatSearchQuery.trim()) return activeMessages
    const q = chatSearchQuery.toLowerCase()
    return activeMessages.filter((m) =>
      (m.decryptedText || m.content || '').toLowerCase().includes(q) ||
      (m.senderName || '').toLowerCase().includes(q)
    )
  }, [activeMessages, chatSearchQuery])

  // Scroll to bottom when active messages grow
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [activeConversationId, activeMessages.length])

  const getConversationDisplay = (conv) => {
    if (conv.isGroup) {
      return {
        title: conv.name || 'Group Chat',
        avatar: conv.avatar || '',
        isOnline: false,
        peer: null,
      }
    }
    const peer =
      (conv.memberProfiles || []).find((m) => m.id !== currentUser?.id) ||
      conv.memberProfiles?.[0]
    const online = peer ? Boolean(onlineUserIds[peer.id] ?? peer.isOnline) : false
    return {
      title: peer?.username || 'Yappy User',
      avatar: peer?.avatar || '',
      isOnline: online,
      peer,
      lastSeen: peer ? lastSeenMap[peer.id] || peer.lastSeen : null,
    }
  }

  const filteredConversations = useMemo(() => {
    if (!sidebarQuery.trim()) return conversations
    const q = sidebarQuery.toLowerCase()
    return conversations.filter((conv) => {
      const { title } = getConversationDisplay(conv)
      return (
        title.toLowerCase().includes(q) ||
        (conv.decryptedPreview || '').toLowerCase().includes(q)
      )
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, sidebarQuery, onlineUserIds])

  const emitTyping = (isTyping, activity = 'typing') => {
    const socket = getSocket()
    if (!socket?.connected || !activeConversationId) return
    socket.emit(isTyping ? 'typing:start' : 'typing:stop', {
      conversationId: activeConversationId,
      activity,
      username: currentUser?.username,
    })
  }

  const handleInputChange = (val) => {
    setText(val)
    if (val.trim()) {
      emitTyping(true, 'typing')
      clearTimeout(typingTimeoutRef.current)
      typingTimeoutRef.current = setTimeout(() => emitTyping(false), 1800)
    } else {
      emitTyping(false)
    }
  }

  const handleFileUpload = async (files) => {
    if (!files || files.length === 0 || !activeConversationId) return
    emitTyping(true, 'uploading')
    try {
      for (const file of Array.from(files).slice(0, 4)) {
        setUploadProgress(5)
        const uploaded = await api.uploadFile(file, (pct) => setUploadProgress(pct))
        setPendingAttachments((prev) => [...prev, uploaded])
      }
    } catch (err) {
      showToast(err.message || 'Upload failed', 'error')
    } finally {
      setUploadProgress(null)
      emitTyping(false)
    }
  }

  const handleSend = async (e) => {
    e?.preventDefault()
    if (!activeConversationId || !currentUser) return

    if (editTarget) {
      if (!text.trim()) return
      await editMessage(activeConversationId, editTarget.id, text.trim(), currentUser)
      setEditTarget(null)
      setText('')
      emitTyping(false)
      return
    }

    if (!text.trim() && pendingAttachments.length === 0) return

    let msgType = 'text'
    if (pendingAttachments.length > 0) {
      const first = pendingAttachments[0]
      if (first.resourceType === 'image') msgType = 'image'
      else if (first.resourceType === 'video') msgType = 'video'
      else if (first.resourceType === 'audio') msgType = 'audio'
      else msgType = 'file'
    }

    const messageText = text.trim()
    const atts = [...pendingAttachments]
    const reply = replyTarget

    setText('')
    setPendingAttachments([])
    setReplyTarget(null)
    setShowEmojiPicker(false)
    emitTyping(false)

    await sendMessage({
      conversationId: activeConversationId,
      currentUser,
      text: messageText,
      attachments: atts,
      type: msgType,
      replyTo: reply,
    })
  }

  const handleSendVoiceNote = async ({ file, duration, waveform }) => {
    setIsRecordingVoice(false)
    emitTyping(false)
    if (!activeConversationId) return
    try {
      setUploadProgress(10)
      const uploaded = await api.uploadFile(file, (pct) => setUploadProgress(pct))
      setUploadProgress(null)
      await sendMessage({
        conversationId: activeConversationId,
        currentUser,
        text: '',
        attachments: [{ ...uploaded, resourceType: 'audio', duration, waveform }],
        type: 'voice',
      })
    } catch (err) {
      setUploadProgress(null)
      showToast(err.message || 'Failed to upload voice note', 'error')
    }
  }

  const handleForwardTo = async (targetConvId) => {
    if (!forwardTarget || !currentUser) return
    await sendMessage({
      conversationId: targetConvId,
      currentUser,
      text: forwardTarget.decryptedText || forwardTarget.content || '',
      attachments: forwardTarget.attachments || [],
      type: forwardTarget.type || 'text',
      forwardedFrom: {
        messageId: forwardTarget.id,
        senderName: forwardTarget.senderName,
      },
    })
    setForwardTarget(null)
    showToast('Message forwarded', 'success')
  }

  const filteredPeople = useMemo(() => {
    if (!sidebarQuery.trim()) return directoryUsers
    const q = sidebarQuery.toLowerCase()
    return directoryUsers.filter(
      (u) =>
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.bio || '').toLowerCase().includes(q)
    )
  }, [directoryUsers, sidebarQuery])

  const inviteUrl =
    typeof window !== 'undefined' && currentUser?.id
      ? `${window.location.origin}/?invite=${encodeURIComponent(currentUser.id)}&from=${encodeURIComponent(currentUser.username || '')}`
      : ''

  const handleCopyInvite = async () => {
    if (!inviteUrl) return
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setInviteCopied(true)
      showToast('Invite link copied!', 'success')
      setTimeout(() => setInviteCopied(false), 2000)
    } catch {
      showToast('Copy failed — please copy the link manually', 'error')
    }
  }

  const handleNativeShareInvite = async () => {
    if (!inviteUrl) return
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Join me on yappy',
          text: `Let's chat securely on yappy! Sign up here:`,
          url: inviteUrl,
        })
        return
      } catch {
        // User cancelled or fallback to copy
      }
    }
    handleCopyInvite()
  }

  const handleStartChatWithPerson = async (person) => {
    try {
      const res = await api.createDirectConversation(person.id)
      if (res?.conversation) {
        await upsertConversation(res.conversation, currentUser.id)
        await openConversation(res.conversation.id, currentUser.id)
        setSidebarTab('chats')
      }
    } catch (err) {
      showToast(err.message || 'Failed to start chat', 'error')
    }
  }

  const activeDisplay = activeConversation
    ? getConversationDisplay(activeConversation)
    : null
  const activeTyping = activeConversationId
    ? typingByConv[activeConversationId] || []
    : []
  const otherMemberIds = activeConversation
    ? (activeConversation.members || []).filter((id) => id !== currentUser?.id)
    : []
  const latestPinned = activeMessages.findLast?.((m) => m.isPinned && !m.deletedForEveryone) ||
    [...activeMessages].reverse().find((m) => m.isPinned && !m.deletedForEveryone)

  return (
    <div className={theme === 'dark' ? 'dark' : ''}>
      <div className="h-dvh w-full overflow-hidden bg-[#f8f7fc] dark:bg-gray-950 text-gray-900 dark:text-gray-100 flex">
        {/* Toast Banner */}
        {toast && (
          <div className="fixed top-4 right-4 z-50 px-4 py-2.5 rounded-xl bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-xs font-bold shadow-xl">
            {toast.message}
          </div>
        )}

        {/* ── LEFT SIDEBAR ── */}
        <aside
          className={`w-full md:w-80 lg:w-[340px] min-w-0 h-full shrink-0 bg-white dark:bg-gray-900 border-r border-[#f1eef7] dark:border-gray-800 flex flex-col ${
            activeConversationId ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Brand + Invite + Compose Header */}
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 flex items-center justify-between">
            <YappyLogo size="sm" />
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setInviteOpen(true)}
                className="p-2 rounded-xl text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                title="Invite Friend"
              >
                <UserPlus className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  loadCallHistory()
                  setCallHistoryOpen(true)
                }}
                className="p-2 rounded-xl text-gray-500 dark:text-gray-400 hover:bg-purple-50 dark:hover:bg-gray-800 hover:text-purple-600 transition-colors cursor-pointer"
                title="Call History"
              >
                <History className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="p-2 rounded-xl border border-[#ece7f6] dark:border-gray-700 text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                title="New Chat or Group"
              >
                <SquarePen className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>

          {/* Search Bar */}
          <div className="px-4 pb-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sidebarQuery}
                onChange={(e) => setSidebarQuery(e.target.value)}
                placeholder={sidebarTab === 'chats' ? 'Search conversations...' : 'Search people on yappy...'}
                className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#f7f6fb] dark:bg-gray-800 border border-[#f0edf7] dark:border-gray-700 text-sm text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
              />
            </div>
          </div>

          {/* Chats | People Switcher */}
          <div className="px-4 pb-2.5">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#f5f3fa] dark:bg-gray-800/80">
              <button
                type="button"
                onClick={() => setSidebarTab('chats')}
                className={`flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  sidebarTab === 'chats'
                    ? 'bg-white dark:bg-gray-900 text-purple-600 dark:text-purple-400 shadow-2xs'
                    : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Chats ({conversations.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSidebarTab('people')
                  loadDirectoryUsers()
                }}
                className={`flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  sidebarTab === 'people'
                    ? 'bg-white dark:bg-gray-900 text-purple-600 dark:text-purple-400 shadow-2xs'
                    : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                People ({directoryUsers.length})
              </button>
            </div>
          </div>

          {/* Offline / Background Sync Banner */}
          {(!isOnline || offlineQueueCount > 0) && (
            <div className="mx-4 mb-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-semibold">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {!isOnline
                    ? `Offline (${offlineQueueCount} queued)`
                    : `${offlineQueueCount} pending sync`}
                </span>
              </div>
              {isOnline && (
                <button
                  type="button"
                  onClick={() => flushOfflineQueue(currentUser?.id)}
                  className="text-purple-600 dark:text-purple-400 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Sync
                </button>
              )}
            </div>
          )}

          {/* Conversation List OR People Directory */}
          <div className="flex-1 overflow-y-auto px-3 space-y-1">
            {sidebarTab === 'people' ? (
              filteredPeople.length === 0 ? (
                <div className="text-center py-12 px-4 space-y-3">
                  <p className="text-xs text-gray-400">
                    {sidebarQuery ? 'No matching users found' : 'No other users signed up yet'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setInviteOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Invite Friends
                  </button>
                </div>
              ) : (
                filteredPeople.map((person) => {
                  const isPersonOnline = Boolean(onlineUserIds[person.id] ?? person.isOnline)
                  return (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => handleStartChatWithPerson(person)}
                      className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl hover:bg-[#f4f1fc] dark:hover:bg-gray-800/70 transition-all text-left cursor-pointer"
                    >
                      <Avatar
                        src={person.avatar}
                        name={person.username}
                        size="md"
                        isOnline={isPersonOnline}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                            {person.username}
                          </p>
                          <span className="text-[10px] font-bold text-purple-600 dark:text-purple-400">
                            Chat
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 truncate flex items-center gap-1 mt-0.5">
                          {person.publicKeyJwk && (
                            <Lock className="w-3 h-3 text-emerald-500 shrink-0" />
                          )}
                          <span className="truncate">{person.bio || person.email}</span>
                        </p>
                      </div>
                    </button>
                  )
                })
              )
            ) : filteredConversations.length === 0 ? (
              <div className="text-center py-12 px-4 space-y-3">
                <p className="text-xs text-gray-400">
                  {sidebarQuery ? 'No matching conversations' : 'No conversations yet'}
                </p>
                {!sidebarQuery && (
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSidebarTab('people')}
                      className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Browse People
                    </button>
                    <button
                      type="button"
                      onClick={() => setInviteOpen(true)}
                      className="px-4 py-2 rounded-xl border border-purple-200 dark:border-purple-800 text-purple-600 dark:text-purple-400 text-xs font-bold cursor-pointer"
                    >
                      Invite
                    </button>
                  </div>
                )}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const { title, avatar, isOnline: peerOnline } = getConversationDisplay(conv)
                const isActive = conv.id === activeConversationId
                const typingList = typingByConv[conv.id] || []
                const typingText =
                  typingList.length > 0
                    ? typingList[0].activity === 'recording'
                      ? 'recording voice...'
                      : typingList[0].activity === 'uploading'
                        ? 'uploading file...'
                        : 'typing...'
                    : null

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => openConversation(conv.id, currentUser.id)}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-2xl transition-all text-left cursor-pointer ${
                      isActive
                        ? 'bg-[#f4f1fc] dark:bg-purple-950/35'
                        : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'
                    }`}
                  >
                    <Avatar
                      src={avatar}
                      name={title}
                      size="md"
                      isGroup={conv.isGroup}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                          {title}
                        </p>
                        <span className="text-[11px] text-gray-400 shrink-0">
                          {formatSidebarTime(conv.lastMessage?.createdAt || conv.updatedAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        {typingText ? (
                          <p className="text-xs font-semibold text-purple-600 dark:text-purple-400 truncate">
                            {typingText}
                          </p>
                        ) : (
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                            {conv.decryptedPreview ||
                              conv.lastMessage?.preview ||
                              'Tap to start yapping'}
                          </p>
                        )}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {conv.unreadCount > 0 && (
                            <span className="min-w-5 h-5 px-1.5 rounded-full bg-purple-600 text-white text-[10px] font-extrabold flex items-center justify-center">
                              {conv.unreadCount}
                            </span>
                          )}
                          {peerOnline && conv.unreadCount === 0 && (
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>

          {/* Bottom User Profile Bar */}
          <div className="p-4 border-t border-[#f1eef7] dark:border-gray-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar
                src={currentUser?.avatar}
                name={currentUser?.username}
                size="sm"
                isOnline={isOnline}
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                  {currentUser?.username}
                </p>
                <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
                  {isOnline ? 'Online' : 'Offline'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
                className="p-2 rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                title="Toggle theme"
              >
                {theme === 'light' ? <Moon className="w-4.5 h-4.5" /> : <Sun className="w-4.5 h-4.5" />}
              </button>
              <Link
                to="/settings"
                className="p-2 rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
                title="Settings"
              >
                <Settings className="w-4.5 h-4.5" />
              </Link>
            </div>
          </div>
        </aside>

        {/* ── RIGHT CHAT PANE ── */}
        <main
          className={`flex-1 min-w-0 h-full flex flex-col bg-[#fcfbfe] dark:bg-gray-950 relative ${
            activeConversationId ? 'flex' : 'hidden md:flex'
          }`}
          onDragOver={(e) => {
            if (!activeConversationId) return
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setIsDragging(false)
            if (activeConversationId && e.dataTransfer?.files?.length) {
              handleFileUpload(e.dataTransfer.files)
            }
          }}
        >
          {/* Drag-and-drop overlay */}
          {isDragging && (
            <div className="absolute inset-0 z-40 bg-purple-600/15 backdrop-blur-xs border-2 border-dashed border-purple-500 m-4 rounded-3xl flex items-center justify-center pointer-events-none">
              <div className="bg-white dark:bg-gray-900 px-6 py-4 rounded-2xl shadow-xl text-center">
                <p className="text-sm font-extrabold text-purple-600 dark:text-purple-400">
                  Drop files to share in chat
                </p>
              </div>
            </div>
          )}

          {!activeConversation ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-5">
              <YappyLogo size="lg" showTagline />
              <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md leading-relaxed">
                Select a conversation or start a new chat, group conversation, or voice/video call.
              </p>
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-purple-50 dark:bg-purple-950/40 border border-purple-100 dark:border-purple-900 text-xs font-semibold text-purple-700 dark:text-purple-300">
                <Lock className="w-3.5 h-3.5" />
                Private & Secure Messaging
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setNewChatOpen(true)}
                  className="px-6 py-3 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white text-sm font-bold shadow-lg shadow-purple-500/20 transition-all cursor-pointer"
                >
                  Start a Conversation
                </button>
                <button
                  type="button"
                  onClick={() => setInviteOpen(true)}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl border border-purple-200 dark:border-purple-800 bg-white dark:bg-gray-900 text-purple-600 dark:text-purple-400 text-sm font-bold hover:bg-purple-50 dark:hover:bg-gray-800 transition-all cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  Invite a Friend
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <header className="min-h-16 sm:h-18 px-3 sm:px-6 py-2.5 sm:py-0 bg-white dark:bg-gray-900 border-b border-[#f1eef7] dark:border-gray-800 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
                <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => openConversation(null, currentUser.id)}
                    className="md:hidden p-1.5 sm:p-2 -ml-1 rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer shrink-0"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <Avatar
                    src={activeDisplay.avatar}
                    name={activeDisplay.title}
                    size="md"
                    isGroup={activeConversation.isGroup}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white truncate">
                        {activeDisplay.title}
                      </h2>
                      <Lock
                        className="w-3.5 h-3.5 text-emerald-500 shrink-0"
                        title="End-to-End Encrypted"
                      />
                    </div>
                    {activeTyping.length > 0 ? (
                      <p className="text-xs font-semibold text-purple-600 dark:text-purple-400">
                        {activeTyping[0].activity === 'recording'
                          ? `${activeTyping[0].username} is recording voice...`
                          : activeTyping[0].activity === 'uploading'
                            ? `${activeTyping[0].username} is uploading...`
                            : `${activeTyping[0].username} is typing...`}
                      </p>
                    ) : activeConversation.isGroup ? (
                      <p className="text-xs text-gray-400">
                        {activeConversation.members?.length || 0} members
                      </p>
                    ) : (
                      <p className="text-xs font-semibold flex items-center gap-1.5 text-gray-500 dark:text-gray-400">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            activeDisplay.isOnline ? 'bg-emerald-500' : 'bg-gray-400'
                          }`}
                        />
                        <span className={activeDisplay.isOnline ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                          {activeDisplay.isOnline
                            ? 'Online'
                            : formatLastSeen(activeDisplay.lastSeen)}
                        </span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Call & Info Controls */}
                <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setChatSearchOpen(!chatSearchOpen)
                      setChatSearchQuery('')
                    }}
                    className={`p-2 rounded-xl transition-colors cursor-pointer ${
                      chatSearchOpen
                        ? 'bg-purple-100 dark:bg-purple-950/40 text-purple-600'
                        : 'text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-gray-800'
                    }`}
                    title="Search messages"
                  >
                    <Search className="w-5 h-5" />
                  </button>

                  {!activeConversation.isGroup && activeDisplay.peer && activeDisplay.peer.id !== currentUser?.id && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          startCall({
                            conversationId: activeConversation.id,
                            peer: activeDisplay.peer,
                            callType: 'audio',
                            currentUser,
                          })
                        }
                        className="p-2 rounded-xl text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                        title="Voice Call"
                      >
                        <Phone className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          startCall({
                            conversationId: activeConversation.id,
                            peer: activeDisplay.peer,
                            callType: 'video',
                            currentUser,
                          })
                        }
                        className="p-2 rounded-xl text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                        title="Video Call"
                      >
                        <Video className="w-5 h-5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => setInfoOpen(true)}
                    className="p-2 rounded-xl text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                    title="Conversation Info"
                  >
                    <Info className="w-5 h-5" />
                  </button>
                </div>
              </header>

              {/* In-Chat Search Bar */}
              {chatSearchOpen && (
                <div className="px-3 sm:px-6 py-2.5 bg-white dark:bg-gray-900 border-b border-[#f1eef7] dark:border-gray-800 flex items-center gap-2">
                  <Search className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    type="text"
                    autoFocus
                    value={chatSearchQuery}
                    onChange={(e) => setChatSearchQuery(e.target.value)}
                    placeholder="Search decrypted messages in this chat..."
                    className="flex-1 min-w-0 text-sm bg-transparent focus:outline-none"
                  />
                  {chatSearchQuery && (
                    <span className="text-xs text-gray-400">
                      {filteredMessages.length} found
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setChatSearchOpen(false)
                      setChatSearchQuery('')
                    }}
                    className="p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Pinned Message Banner */}
              {latestPinned && (
                <div className="px-3 sm:px-6 py-2 bg-purple-50/70 dark:bg-purple-950/20 border-b border-purple-100 dark:border-purple-900/40 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Pin className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                    <span className="font-bold text-purple-700 dark:text-purple-300 shrink-0">
                      Pinned:
                    </span>
                    <span className="truncate text-gray-700 dark:text-gray-200">
                      {latestPinned.decryptedText || '[Attachment]'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInfoOpen(true)}
                    className="text-purple-600 font-bold shrink-0 ml-2 cursor-pointer"
                  >
                    View
                  </button>
                </div>
              )}

              {/* Message Feed */}
              <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-8 py-4 sm:py-6 space-y-3 sm:space-y-4">
                {filteredMessages.map((msg, idx) => {
                  const prev = filteredMessages[idx - 1]
                  const showDate =
                    !prev ||
                    new Date(prev.createdAt).toDateString() !==
                      new Date(msg.createdAt).toDateString()

                  return (
                    <div key={msg.id || msg.clientMessageId} className="space-y-4">
                      {showDate && (
                        <div className="flex justify-center">
                          <span className="px-3.5 py-1 rounded-full bg-[#f0eef7] dark:bg-gray-800 text-[11px] font-bold text-gray-500 dark:text-gray-400">
                            {formatDateDivider(msg.createdAt)}
                          </span>
                        </div>
                      )}

                      <MessageBubble
                        message={msg}
                        isOwn={msg.senderId === currentUser?.id}
                        isGroup={activeConversation.isGroup}
                        otherMemberIds={otherMemberIds}
                        onReply={(m) => {
                          setEditTarget(null)
                          setReplyTarget(m)
                        }}
                        onEdit={(m) => {
                          setReplyTarget(null)
                          setEditTarget(m)
                          setText(m.decryptedText || '')
                        }}
                        onDelete={(id, mode) =>
                          deleteMessage(activeConversation.id, id, mode)
                        }
                        onReact={(id, emoji) => toggleReaction(id, emoji)}
                        onPin={(id) => togglePin(id)}
                        onForward={(m) => setForwardTarget(m)}
                        onOpenMedia={(att) => setLightboxMedia(att)}
                      />
                    </div>
                  )
                })}

                {/* Animated Typing Bubble */}
                {activeTyping.length > 0 && (
                  <div className="flex items-start">
                    <div className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl rounded-bl-md bg-white dark:bg-gray-800 border border-[#f3f0f7] dark:border-gray-700 shadow-xs">
                      <div className="flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-purple-600 animate-bounce [animation-delay:0ms]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-purple-600 animate-bounce [animation-delay:150ms]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-purple-600 animate-bounce [animation-delay:300ms]" />
                      </div>
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {activeTyping[0].username}{' '}
                        {activeTyping[0].activity === 'recording'
                          ? 'is recording voice...'
                          : activeTyping[0].activity === 'uploading'
                            ? 'is uploading file...'
                            : 'is typing...'}
                      </span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Reply / Edit / Attachment Previews */}
              {(replyTarget || editTarget || pendingAttachments.length > 0 || uploadProgress !== null) && (
                <div className="px-3 sm:px-6 py-2.5 bg-white dark:bg-gray-900 border-t border-[#f1eef7] dark:border-gray-800 space-y-2 shrink-0">
                  {replyTarget && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-purple-50 dark:bg-purple-950/30 border-l-4 border-purple-600 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-purple-700 dark:text-purple-300">
                          Replying to {replyTarget.senderName}
                        </p>
                        <p className="text-gray-500 truncate">
                          {replyTarget.decryptedText || '[Attachment]'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyTarget(null)}
                        className="p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {editTarget && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border-l-4 border-amber-500 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-amber-700 dark:text-amber-300">
                          Editing message
                        </p>
                        <p className="text-gray-500 truncate max-w-full sm:max-w-md">
                          {editTarget.decryptedText}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditTarget(null)
                          setText('')
                        }}
                        className="p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {uploadProgress !== null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-bold text-purple-600">
                        <span>Uploading media...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-purple-100 dark:bg-gray-800 overflow-hidden">
                        <div
                          className="h-full bg-purple-600 transition-all"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {pendingAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {pendingAttachments.map((att, idx) => (
                        <div
                          key={`${att.url}-${idx}`}
                          className="relative flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-gray-800 text-xs"
                        >
                          {att.resourceType === 'image' ? (
                            <img
                              src={att.url}
                              alt={att.name}
                              className="w-8 h-8 rounded-lg object-cover"
                            />
                          ) : (
                            <FileText className="w-4 h-4 text-purple-600" />
                          )}
                          <span className="max-w-[140px] truncate font-medium">{att.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-0.5 text-gray-400 hover:text-red-500 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Bottom Composer */}
              <footer className="px-3 sm:px-6 py-2.5 sm:py-3.5 bg-white dark:bg-gray-900 border-t border-[#f1eef7] dark:border-gray-800 relative shrink-0">
                {showEmojiPicker && (
                  <div className="absolute bottom-18 right-3 sm:right-16 z-30 p-3 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-xl grid grid-cols-8 gap-1 sm:gap-1.5 max-w-[calc(100vw-1.5rem)]">
                    {EMOJI_PALETTE.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setText((prev) => prev + emoji)}
                        className="text-xl p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,video/*,audio/*,.pdf,.txt,.csv,.zip,.doc,.docx"
                  className="hidden"
                  onChange={(e) => {
                    handleFileUpload(e.target.files)
                    e.target.value = ''
                  }}
                />

                {isRecordingVoice ? (
                  <VoiceRecorder
                    onSend={handleSendVoiceNote}
                    onCancel={() => {
                      setIsRecordingVoice(false)
                      emitTyping(false)
                    }}
                  />
                ) : (
                  <form onSubmit={handleSend} className="flex items-center gap-2 sm:gap-2.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-10 h-10 rounded-full border border-[#e5e0f4] dark:border-gray-700 text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-gray-800 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                      title="Attach media or file"
                    >
                      <Plus className="w-5 h-5" />
                    </button>

                    <div className="flex-1 min-w-0 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-full bg-[#f8f7fc] dark:bg-gray-800 border border-[#ece8f7] dark:border-gray-700 focus-within:ring-2 focus-within:ring-purple-500/40">
                      <input
                        type="text"
                        value={text}
                        onChange={(e) => handleInputChange(e.target.value)}
                        placeholder="Type a message..."
                        className="flex-1 min-w-0 bg-transparent text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                        className="text-gray-400 hover:text-purple-600 shrink-0 cursor-pointer"
                        title="Emoji"
                      >
                        <Smile className="w-5 h-5" />
                      </button>
                      {!text.trim() && pendingAttachments.length === 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsRecordingVoice(true)
                            emitTyping(true, 'recording')
                          }}
                          className="text-gray-400 hover:text-purple-600 shrink-0 cursor-pointer"
                          title="Record Voice Note"
                        >
                          <Mic className="w-5 h-5" />
                        </button>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={!text.trim() && pendingAttachments.length === 0}
                      className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-purple-600 hover:bg-purple-700 disabled:opacity-45 text-white flex items-center justify-center shrink-0 shadow-md shadow-purple-600/20 transition-all active:scale-95 cursor-pointer"
                      title="Send"
                    >
                      <Send className="w-4.5 h-4.5 ml-0.5" />
                    </button>
                  </form>
                )}
              </footer>
            </>
          )}
        </main>

        {/* Modals & Drawers */}
        <NewChatModal open={newChatOpen} onClose={() => setNewChatOpen(false)} />

        <ChatInfoDrawer
          open={infoOpen}
          onClose={() => setInfoOpen(false)}
          conversation={activeConversation}
          messages={activeMessages}
          onSelectMedia={(att) => setLightboxMedia(att)}
        />

        <CallOverlay />

        {/* Invite Friend Modal */}
        {inviteOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-gray-900 rounded-3xl w-full max-w-md p-4 sm:p-6 space-y-5 shadow-2xl border border-gray-200 dark:border-gray-800">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base text-gray-900 dark:text-white">
                      Invite to yappy
                    </h3>
                    <p className="text-xs text-gray-400">
                      Friends who sign up with this link connect with you automatically
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="p-1.5 rounded-xl text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3 rounded-2xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteUrl}
                  onClick={(e) => e.target.select()}
                  className="flex-1 min-w-0 bg-transparent text-xs font-mono text-gray-700 dark:text-gray-200 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {inviteCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {inviteCopied ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleNativeShareInvite}
                  className="w-full py-2.5 rounded-xl border border-purple-200 dark:border-purple-800 text-purple-600 dark:text-purple-400 text-xs font-bold inline-flex items-center justify-center gap-2 hover:bg-purple-50 dark:hover:bg-purple-950/30 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  Share Invite Link
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Forward Modal */}
        {forwardTarget && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-gray-900 rounded-3xl w-full max-w-sm p-5 space-y-4 shadow-2xl border border-gray-200 dark:border-gray-800">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-base flex items-center gap-2">
                  <Forward className="w-4 h-4 text-purple-600" /> Forward to...
                </h3>
                <button
                  type="button"
                  onClick={() => setForwardTarget(null)}
                  className="p-1 text-gray-400 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto space-y-1">
                {conversations.map((conv) => {
                  const { title, avatar } = getConversationDisplay(conv)
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => handleForwardTo(conv.id)}
                      className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-purple-50 dark:hover:bg-gray-800 text-left cursor-pointer"
                    >
                      <Avatar src={avatar} name={title} size="sm" isGroup={conv.isGroup} />
                      <span className="text-sm font-bold truncate">{title}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* Global Call History Modal */}
        {callHistoryOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-gray-900 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl border border-gray-200 dark:border-gray-800 max-h-[80vh] flex flex-col">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-lg">Local Call History</h3>
                <div className="flex items-center gap-2">
                  {callHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={clearAllCallHistory}
                      className="text-xs font-bold text-red-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCallHistoryOpen(false)}
                    className="p-1 text-gray-400 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2">
                {callHistory.length === 0 ? (
                  <p className="text-center text-xs text-gray-400 py-8">
                    No calls logged on this device yet.
                  </p>
                ) : (
                  callHistory.map((c) => (
                    <div
                      key={c.callId}
                      className="flex items-center justify-between p-3 rounded-2xl bg-gray-50 dark:bg-gray-800/60"
                    >
                      <div className="flex items-center gap-3">
                        <Avatar src={c.peerAvatar} name={c.peerName} size="sm" />
                        <div>
                          <p className="text-sm font-bold">{c.peerName}</p>
                          <p className="text-[11px] text-gray-400 capitalize">
                            {c.direction} {c.callType} • {c.status} •{' '}
                            {new Date(c.startedAt).toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-mono font-bold text-gray-500">
                        {c.durationSeconds > 0 ? `${c.durationSeconds}s` : '--'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Image / Video Lightbox */}
        {lightboxMedia && (
          <div
            className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
            onClick={() => setLightboxMedia(null)}
          >
            <button
              type="button"
              onClick={() => setLightboxMedia(null)}
              className="absolute top-5 right-5 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
            {lightboxMedia.resourceType === 'video' ? (
              <video
                src={lightboxMedia.url}
                controls
                autoPlay
                className="max-w-full max-h-[85vh] rounded-2xl"
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <img
                src={lightboxMedia.url}
                alt={lightboxMedia.name}
                className="max-w-full max-h-[85vh] rounded-2xl object-contain"
                onClick={(e) => e.stopPropagation()}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
