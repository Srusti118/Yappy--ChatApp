import { useEffect, useState } from 'react'
import {
  X,
  Pin,
  Phone,
  Video,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  UserPlus,
  UserMinus,
  Crown,
  LogOut,
  MonitorUp,
  Edit2,
  Trash2,
} from 'lucide-react'
import { api } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useChatStore } from '../store/useChatStore'
import { useCallStore } from '../store/useCallStore'
import { Avatar } from './Avatar'

export function ChatInfoDrawer({
  open,
  onClose,
  conversation,
  messages = [],
  onSelectMedia,
}) {
  const { currentUser } = useAuth()
  const { upsertConversation, deleteConversation, showToast } = useChatStore()
  const { callHistory, loadCallHistory } = useCallStore()

  const [editingGroup, setEditingGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [groupDesc, setGroupDesc] = useState('')
  const [addingMembers, setAddingMembers] = useState(false)
  const [candidateUsers, setCandidateUsers] = useState([])
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [deletingChat, setDeletingChat] = useState(false)

  const peer = !conversation?.isGroup
    ? (conversation?.memberProfiles || []).find((m) => m.id !== currentUser?.id) ||
      conversation?.memberProfiles?.[0]
    : null

  useEffect(() => {
    if (!open) return
    loadCallHistory()
  }, [open, loadCallHistory])

  if (!open || !conversation) return null

  const isAdmin =
    conversation.isGroup && (conversation.admins || []).includes(currentUser?.id)
  const canDeleteChat = !conversation.isGroup || isAdmin
  const confirmDelete = confirmDeleteId === conversation.id

  const handleClose = () => {
    setConfirmDeleteId(null)
    onClose()
  }

  const handleDeleteChat = async () => {
    setDeletingChat(true)
    try {
      await deleteConversation(conversation.id)
      setConfirmDeleteId(null)
      onClose()
      showToast('Chat deleted', 'info')
    } catch (err) {
      showToast(err.message || 'Failed to delete chat', 'error')
    } finally {
      setDeletingChat(false)
    }
  }
  const pinnedMsgs = messages.filter((m) => m.isPinned && !m.deletedForEveryone)
  const mediaAttachments = messages
    .filter((m) => !m.deletedForEveryone && m.attachments?.length > 0)
    .flatMap((m) =>
      m.attachments.filter((a) => a.resourceType === 'image' || a.resourceType === 'video')
    )

  const relevantCalls = callHistory.filter(
    (c) => c.conversationId === conversation.id || (peer && c.peerId === peer.id)
  )

  const handleSaveGroupMeta = async (e) => {
    e.preventDefault()
    try {
      const res = await api.updateGroup(conversation.id, {
        name: groupName.trim(),
        description: groupDesc.trim(),
      })
      if (res?.conversation) {
        await upsertConversation(res.conversation, currentUser.id)
      }
      setEditingGroup(false)
      showToast('Group updated', 'success')
    } catch (err) {
      showToast(err.message, 'error')
    }
  }

  const handleOpenAddMember = async () => {
    setAddingMembers(!addingMembers)
    if (!addingMembers) {
      const res = await api.listUsers().catch(() => ({ users: [] }))
      const existing = new Set(conversation.members || [])
      setCandidateUsers((res.users || []).filter((u) => !existing.has(u.id)))
    }
  }

  const handleAddMember = async (memberId) => {
    try {
      const res = await api.addGroupMembers(conversation.id, { memberIds: [memberId] })
      if (res?.conversation) {
        await upsertConversation(res.conversation, currentUser.id)
      }
      setCandidateUsers((prev) => prev.filter((u) => u.id !== memberId))
      showToast('Member added to group', 'success')
    } catch (err) {
      showToast(err.message, 'error')
    }
  }

  const handleRemoveMember = async (memberId) => {
    try {
      const res = await api.removeGroupMember(conversation.id, memberId)
      if (memberId === currentUser.id) {
        onClose()
        return
      }
      if (res?.conversation) {
        await upsertConversation(res.conversation, currentUser.id)
      }
      showToast('Member removed', 'info')
    } catch (err) {
      showToast(err.message, 'error')
    }
  }

  const handleToggleAdmin = async (memberId, nextAdmin) => {
    try {
      const res = await api.toggleGroupAdmin(conversation.id, memberId, nextAdmin)
      if (res?.conversation) {
        await upsertConversation(res.conversation, currentUser.id)
      }
    } catch (err) {
      showToast(err.message, 'error')
    }
  }

  return (
    <div className="fixed inset-y-0 right-0 z-40 w-full sm:w-96 bg-white dark:bg-gray-900 border-l border-[#f3f0f7] dark:border-gray-800 shadow-2xl flex flex-col">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#f3f0f7] dark:border-gray-800">
        <h3 className="font-extrabold text-base text-gray-900 dark:text-white">
          {conversation.isGroup ? 'Group Info' : 'Contact Info'}
        </h3>
        <button
          type="button"
          onClick={handleClose}
          className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-6">
        {/* Profile Header */}
        <div className="flex flex-col items-center text-center space-y-2.5">
          <Avatar
            src={conversation.isGroup ? conversation.avatar : peer?.avatar}
            name={conversation.isGroup ? conversation.name : peer?.username}
            size="xl"
            isGroup={conversation.isGroup}
          />
          {!editingGroup ? (
            <>
              <div className="flex items-center gap-2">
                <h4 className="text-xl font-extrabold text-gray-900 dark:text-white">
                  {conversation.isGroup ? conversation.name : peer?.username}
                </h4>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupName(conversation.name || '')
                      setGroupDesc(conversation.description || '')
                      setEditingGroup(true)
                    }}
                    className="p-1 text-gray-400 hover:text-purple-600 cursor-pointer"
                    title="Edit group"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 max-w-xs">
                {conversation.isGroup
                  ? conversation.description || `${conversation.members?.length || 0} members`
                  : peer?.bio || peer?.email}
              </p>
            </>
          ) : (
            <form onSubmit={handleSaveGroupMeta} className="w-full space-y-2 pt-2">
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm"
                placeholder="Group name"
              />
              <input
                type="text"
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-xs"
                placeholder="Group description"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingGroup(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-gray-500 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-purple-600 text-white text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Group Members & Controls */}
        {conversation.isGroup && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-gray-400">
                Members ({conversation.memberProfiles?.length || 0})
              </h4>
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleOpenAddMember}
                  className="inline-flex items-center gap-1 text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Add
                </button>
              )}
            </div>

            {addingMembers && (
              <div className="p-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 space-y-1.5 max-h-40 overflow-y-auto">
                {candidateUsers.length === 0 ? (
                  <p className="text-xs text-gray-400 text-center py-2">No other users to add</p>
                ) : (
                  candidateUsers.map((u) => (
                    <div key={u.id} className="flex items-center justify-between py-1">
                      <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                        {u.username}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAddMember(u.id)}
                        className="px-2.5 py-1 rounded-lg bg-purple-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            <div className="space-y-1.5">
              {(conversation.memberProfiles || []).map((m) => {
                const memberIsAdmin = (conversation.admins || []).includes(m.id)
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between p-2 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={m.avatar} name={m.username} size="sm" isOnline={m.isOnline} />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-gray-800 dark:text-gray-100 truncate">
                          {m.username} {m.id === currentUser?.id && '(You)'}
                        </p>
                        {memberIsAdmin && (
                          <span className="text-[10px] font-bold text-purple-600 dark:text-purple-400 inline-flex items-center gap-0.5">
                            <Crown className="w-2.5 h-2.5" /> Admin
                          </span>
                        )}
                      </div>
                    </div>

                    {isAdmin && m.id !== currentUser?.id && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleAdmin(m.id, !memberIsAdmin)}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/30 cursor-pointer"
                          title={memberIsAdmin ? 'Dismiss admin' : 'Make admin'}
                        >
                          <Crown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m.id)}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          title="Remove member"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            <button
              type="button"
              onClick={() => handleRemoveMember(currentUser.id)}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/20 cursor-pointer"
            >
              <LogOut className="w-4 h-4" /> Leave Group
            </button>
          </div>
        )}

        {/* Pinned Messages */}
        <div className="space-y-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
            <Pin className="w-3.5 h-3.5" /> Pinned Messages ({pinnedMsgs.length})
          </h4>
          {pinnedMsgs.length === 0 ? (
            <p className="text-xs text-gray-400">No pinned messages yet.</p>
          ) : (
            <div className="space-y-1.5">
              {pinnedMsgs.map((pm) => (
                <div
                  key={pm.id}
                  className="p-2.5 rounded-xl bg-gray-50 dark:bg-gray-800/70 text-xs text-gray-700 dark:text-gray-200"
                >
                  <p className="font-bold text-purple-600 dark:text-purple-400 text-[11px]">
                    {pm.senderName}
                  </p>
                  <p className="truncate mt-0.5">{pm.decryptedText || '[Attachment]'}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Shared Media */}
        <div className="space-y-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-gray-400">
            Shared Media ({mediaAttachments.length})
          </h4>
          {mediaAttachments.length === 0 ? (
            <p className="text-xs text-gray-400">No shared photos or videos yet.</p>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {mediaAttachments.slice(0, 9).map((att, idx) => (
                <button
                  key={`${att.url}-${idx}`}
                  type="button"
                  onClick={() => onSelectMedia?.(att)}
                  className="aspect-square rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-800 cursor-pointer"
                >
                  {att.resourceType === 'video' ? (
                    <video src={att.url} className="w-full h-full object-cover" />
                  ) : (
                    <img src={att.url} alt={att.name} className="w-full h-full object-cover" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Local Call History */}
        <div className="space-y-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-gray-400">
            Local Call History ({relevantCalls.length})
          </h4>
          {relevantCalls.length === 0 ? (
            <p className="text-xs text-gray-400">No call logs recorded on this device.</p>
          ) : (
            <div className="space-y-1.5">
              {relevantCalls.slice(0, 10).map((call) => (
                <div
                  key={call.callId}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-gray-50 dark:bg-gray-800/60 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    {call.status === 'missed' || call.status === 'rejected' ? (
                      <PhoneMissed className="w-4 h-4 text-red-500" />
                    ) : call.direction === 'incoming' ? (
                      <PhoneIncoming className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <PhoneOutgoing className="w-4 h-4 text-purple-600" />
                    )}
                    <div>
                      <p className="font-bold text-gray-800 dark:text-gray-100 flex items-center gap-1">
                        {call.callType === 'video' ? (
                          <Video className="w-3 h-3" />
                        ) : (
                          <Phone className="w-3 h-3" />
                        )}
                        <span className="capitalize">{call.status}</span>
                        {call.hadScreenShare && (
                          <MonitorUp className="w-3 h-3 text-purple-500" title="Screen shared" />
                        )}
                      </p>
                      <p className="text-[10px] text-gray-400">
                        {new Date(call.startedAt).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-gray-500">
                    {call.durationSeconds > 0 ? `${call.durationSeconds}s` : '--'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Delete Chat */}
        {canDeleteChat && (
          <div className="pt-2 border-t border-[#f3f0f7] dark:border-gray-800">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(conversation.id)}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/20 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" /> Delete Chat
              </button>
            ) : (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/50 space-y-2.5">
                <p className="text-xs font-semibold text-red-700 dark:text-red-300 text-center">
                  Delete this chat and all its messages for everyone?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deletingChat}
                    onClick={() => setConfirmDeleteId(null)}
                    className="flex-1 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingChat}
                    onClick={handleDeleteChat}
                    className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                  >
                    {deletingChat ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
