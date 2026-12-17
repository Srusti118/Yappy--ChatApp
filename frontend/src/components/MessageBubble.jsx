import { useState } from 'react'
import {
  Check,
  CheckCheck,
  Clock,
  Lock,
  Reply,
  Edit3,
  Trash2,
  Pin,
  SmilePlus,
  Forward,
  FileText,
  Download,
  MoreHorizontal,
} from 'lucide-react'
import { VoiceNotePlayer } from './VoiceNotePlayer'

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

function formatTime(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function MessageBubble({
  message,
  isOwn,
  isGroup,
  otherMemberIds = [],
  onReply,
  onEdit,
  onDelete,
  onReact,
  onPin,
  onForward,
  onOpenMedia,
}) {
  const [showActions, setShowActions] = useState(false)
  const [showReactions, setShowReactions] = useState(false)
  const [nowTs, setNowTs] = useState(() => Date.now())

  const canEdit =
    isOwn &&
    !message.deletedForEveryone &&
    message.type === 'text' &&
    nowTs - new Date(message.createdAt).getTime() <= 15 * 60 * 1000

  // Status receipt ticks for outgoing messages
  const isRead = otherMemberIds.some((id) =>
    (message.readBy || []).some((r) => r.userId === id)
  )
  const isDelivered = otherMemberIds.some((id) =>
    (message.deliveredTo || []).some((d) => d.userId === id)
  )

  const renderStatusIcon = () => {
    if (!isOwn) return null
    if (message.localStatus === 'queued') {
      return <Clock className="w-3.5 h-3.5 text-amber-500" title="Queued offline" />
    }
    if (message.localStatus === 'sending') {
      return <Check className="w-3.5 h-3.5 text-gray-400" title="Sending" />
    }
    if (isRead) {
      return <CheckCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" title="Read" />
    }
    if (isDelivered) {
      return <CheckCheck className="w-3.5 h-3.5 text-gray-400" title="Delivered" />
    }
    return <Check className="w-3.5 h-3.5 text-gray-400" title="Sent" />
  }

  // Group reactions by emoji
  const groupedReactions = (message.reactions || []).reduce((acc, r) => {
    if (!acc[r.emoji]) acc[r.emoji] = []
    acc[r.emoji].push(r)
    return acc
  }, {})

  return (
    <div
      className={`group flex flex-col ${isOwn ? 'items-end' : 'items-start'} relative`}
      onMouseLeave={() => {
        setShowActions(false)
        setShowReactions(false)
      }}
    >
      <div className={`flex items-end gap-1 sm:gap-2 max-w-[92%] sm:max-w-[70%] min-w-0 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
        {/* Message Bubble */}
        <div
          className={`relative min-w-0 rounded-2xl px-3 sm:px-4 py-2 sm:py-2.5 shadow-[0_1px_4px_rgba(0,0,0,0.04)] transition-all ${
            message.deletedForEveryone
              ? 'bg-gray-100 dark:bg-gray-800/60 text-gray-400 italic border border-gray-200/70 dark:border-gray-700'
              : isOwn
                ? 'bg-[#ede9fe] dark:bg-purple-900/45 text-gray-900 dark:text-gray-100 rounded-br-md'
                : 'bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-[#f3f0f7] dark:border-gray-700/80 rounded-bl-md'
          }`}
        >
          {/* Sender name in group chats */}
          {!isOwn && isGroup && !message.deletedForEveryone && (
            <p className="text-[11px] font-bold text-purple-600 dark:text-purple-400 mb-1">
              {message.senderName}
            </p>
          )}

          {/* Forwarded badge */}
          {message.forwardedFrom?.messageId && !message.deletedForEveryone && (
            <p className="text-[10px] italic text-gray-500 dark:text-gray-400 flex items-center gap-1 mb-1">
              <Forward className="w-3 h-3" /> Forwarded
            </p>
          )}

          {/* Reply quote block */}
          {message.replyTo?.messageId && !message.deletedForEveryone && (
            <div className="mb-2 pl-2.5 py-1 pr-2 rounded-lg bg-black/5 dark:bg-white/10 border-l-3 border-purple-500 text-xs">
              <p className="font-bold text-purple-700 dark:text-purple-300 text-[11px]">
                {message.replyTo.senderName || 'Message'}
              </p>
              <p className="text-gray-600 dark:text-gray-300 truncate max-w-[180px] sm:max-w-[220px]">
                {message.replyTo.decryptedPreview || message.replyTo.preview || '[Attachment]'}
              </p>
            </div>
          )}

          {/* Attachments */}
          {!message.deletedForEveryone && message.attachments?.length > 0 && (
            <div className="space-y-2 mb-1.5">
              {message.attachments.map((att, idx) => {
                if (att.resourceType === 'image') {
                  return (
                    <button
                      key={`${att.url}-${idx}`}
                      type="button"
                      onClick={() => onOpenMedia?.(att)}
                      className="block rounded-xl overflow-hidden w-full max-w-full sm:max-w-[280px] cursor-pointer"
                    >
                      <img
                        src={att.url}
                        alt={att.name}
                        className="w-full max-h-64 object-cover rounded-xl"
                      />
                    </button>
                  )
                }

                if (att.resourceType === 'video') {
                  return (
                    <video
                      key={`${att.url}-${idx}`}
                      src={att.url}
                      controls
                      className="rounded-xl w-full max-w-full sm:max-w-[280px] max-h-64 bg-black"
                    />
                  )
                }

                if (att.resourceType === 'audio' || message.type === 'voice') {
                  return (
                    <VoiceNotePlayer
                      key={`${att.url}-${idx}`}
                      src={att.url}
                      duration={att.duration}
                      waveform={att.waveform}
                      isOwn={isOwn}
                    />
                  )
                }

                return (
                  <a
                    key={`${att.url}-${idx}`}
                    href={att.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/5 dark:bg-white/10 hover:bg-black/10 transition-colors"
                  >
                    <FileText className="w-5 h-5 text-purple-600 dark:text-purple-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate max-w-[140px] sm:max-w-[170px]">{att.name}</p>
                      <p className="text-[10px] text-gray-500">
                        {att.size ? `${Math.round(att.size / 1024)} KB` : 'File'}
                      </p>
                    </div>
                    <Download className="w-4 h-4 text-gray-500 shrink-0" />
                  </a>
                )
              })}
            </div>
          )}

          {/* Text + Inline timestamp & ticks */}
          <div className="flex flex-wrap items-end gap-x-2.5 gap-y-0.5">
            {message.decryptedText && (
              <p className="text-[14px] leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {message.decryptedText}
              </p>
            )}
            <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-gray-500 dark:text-gray-400 select-none shrink-0 pt-1">
              {message.isPinned && <Pin className="w-2.5 h-2.5 text-purple-600" />}
              {message.isEncrypted && !message.deletedForEveryone && (
                <Lock className="w-2.5 h-2.5 text-purple-500/70" title="E2E Encrypted" />
              )}
              {message.isEdited && <span>(edited)</span>}
              <span>{formatTime(message.createdAt)}</span>
              {renderStatusIcon()}
            </span>
          </div>
        </div>

        {/* Hover Action Trigger */}
        {!message.deletedForEveryone && (
          <div className="relative opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 pb-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowReactions(!showReactions)
                setShowActions(false)
              }}
              className="p-1.5 rounded-full text-gray-400 hover:text-purple-600 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
              title="React"
            >
              <SmilePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setNowTs(Date.now())
                setShowActions(!showActions)
                setShowReactions(false)
              }}
              className="p-1.5 rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
              title="Message options"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {/* Quick Reaction Popover */}
            {showReactions && (
              <div
                className={`absolute bottom-8 z-30 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-lg ${
                  isOwn ? 'right-0' : 'left-0'
                }`}
              >
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onReact(message.id, emoji)
                      setShowReactions(false)
                    }}
                    className="text-base hover:scale-125 transition-transform px-0.5 cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {/* Message Context Menu */}
            {showActions && (
              <div
                className={`absolute bottom-8 z-30 w-44 py-1.5 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-xl text-xs font-semibold ${
                  isOwn ? 'right-0' : 'left-0'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onReply(message)
                    setShowActions(false)
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                >
                  <Reply className="w-3.5 h-3.5" /> Reply
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onForward(message)
                    setShowActions(false)
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                >
                  <Forward className="w-3.5 h-3.5" /> Forward
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPin(message.id)
                    setShowActions(false)
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                >
                  <Pin className="w-3.5 h-3.5" /> {message.isPinned ? 'Unpin' : 'Pin'}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      onEdit(message)
                      setShowActions(false)
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onDelete(message.id, 'me')
                    setShowActions(false)
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete for me
                </button>
                {isOwn && (
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(message.id, 'everyone')
                      setShowActions(false)
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete for everyone
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Rendered Emoji Reactions */}
      {Object.keys(groupedReactions).length > 0 && !message.deletedForEveryone && (
        <div className="flex flex-wrap gap-1 mt-1 px-1">
          {Object.entries(groupedReactions).map(([emoji, list]) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onReact(message.id, emoji)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-gray-800 border border-purple-100 dark:border-gray-700 shadow-2xs text-xs hover:scale-105 transition-transform cursor-pointer"
            >
              <span>{emoji}</span>
              <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                {list.length}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
