import { useState, useEffect } from 'react'
import { X, Search, Users, MessageSquarePlus, Lock, Check } from 'lucide-react'
import { api } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useChatStore } from '../store/useChatStore'
import {
  cacheGroupKeyJwk,
  createEncryptedGroupKeys,
} from '../services/cryptoService'
import { Avatar } from './Avatar'

export function NewChatModal({ open, onClose }) {
  const { currentUser } = useAuth()
  const { upsertConversation, openConversation, onlineUserIds, directoryUsers } = useChatStore()
  const [tab, setTab] = useState('direct') // 'direct' | 'group'
  const [query, setQuery] = useState('')
  const [users, setUsers] = useState([])
  const [loadedKey, setLoadedKey] = useState(null)
  const [selectedIds, setSelectedIds] = useState([])
  const [groupName, setGroupName] = useState('')
  const [groupDesc, setGroupDesc] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const loading = open && loadedKey !== query

  useEffect(() => {
    if (!open) return
    let active = true
    api
      .listUsers(query)
      .then((res) => {
        if (active) setUsers(res.users || [])
      })
      .catch(() => {
        if (active) setUsers([])
      })
      .finally(() => {
        if (active) setLoadedKey(query)
      })
    return () => {
      active = false
    }
  }, [open, query, directoryUsers.length])

  if (!open) return null

  const handleStartDirect = async (targetUser) => {
    setSubmitting(true)
    setError('')
    try {
      const res = await api.createDirectConversation(targetUser.id)
      if (res?.conversation) {
        await upsertConversation(res.conversation, currentUser.id)
        await openConversation(res.conversation.id, currentUser.id)
        onClose()
      }
    } catch (err) {
      setError(err.message || 'Could not start conversation')
    } finally {
      setSubmitting(false)
    }
  }

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const handleCreateGroup = async (e) => {
    e.preventDefault()
    if (!groupName.trim()) {
      setError('Please enter a group name')
      return
    }
    if (selectedIds.length === 0) {
      setError('Select at least one member')
      return
    }

    setSubmitting(true)
    setError('')
    try {
      const selectedMembers = users.filter((u) => selectedIds.includes(u.id))
      const allParticipants = [
        { id: currentUser.id, publicKeyJwk: currentUser.publicKeyJwk },
        ...selectedMembers,
      ]
      const { groupKeyJwk, encryptedGroupKeys } = await createEncryptedGroupKeys(
        currentUser.id,
        allParticipants,
        'group-init'
      )

      const res = await api.createGroupConversation({
        name: groupName.trim(),
        description: groupDesc.trim(),
        memberIds: selectedIds,
        encryptedGroupKeys,
      })

      if (res?.conversation) {
        if (groupKeyJwk) {
          await cacheGroupKeyJwk(currentUser.id, res.conversation.id, groupKeyJwk, 1)
        }
        await upsertConversation(res.conversation, currentUser.id)
        await openConversation(res.conversation.id, currentUser.id)
        setGroupName('')
        setGroupDesc('')
        setSelectedIds([])
        onClose()
      }
    } catch (err) {
      setError(err.message || 'Failed to create group')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 border border-[#f3f0f7] dark:border-gray-800 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#f3f0f7] dark:border-gray-800">
          <h2 className="text-lg font-extrabold text-gray-900 dark:text-white">
            Start Yapping
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-gray-100 dark:bg-gray-800 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setTab('direct')
                setError('')
              }}
              className={`flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                tab === 'direct'
                  ? 'bg-white dark:bg-gray-900 text-purple-600 dark:text-purple-400 shadow-xs'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              <MessageSquarePlus className="w-4 h-4" />
              Direct Chat
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('group')
                setError('')
              }}
              className={`flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                tab === 'group'
                  ? 'bg-white dark:bg-gray-900 text-purple-600 dark:text-purple-400 shadow-xs'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              <Users className="w-4 h-4" />
              New Group
            </button>
          </div>
        </div>

        {tab === 'group' && (
          <div className="px-6 pt-4 space-y-2.5">
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group name (e.g. BinaryBrains Team)"
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
            <input
              type="text"
              value={groupDesc}
              onChange={(e) => setGroupDesc(e.target.value)}
              placeholder="Description (optional)"
              className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>
        )}

        {/* Search Users */}
        <div className="px-6 pt-3 pb-2">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people by name or email..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-100/80 dark:bg-gray-800 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>
        </div>

        {error && (
          <p className="px-6 text-xs font-semibold text-red-500">{error}</p>
        )}

        {/* User List */}
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-1">
          {loading ? (
            <p className="text-center text-xs text-gray-400 py-8">Loading users...</p>
          ) : users.length === 0 ? (
            <p className="text-center text-xs text-gray-400 py-8">
              No users found. Invite another account to start chatting!
            </p>
          ) : (
            users.map((u) => {
              const isSelected = selectedIds.includes(u.id)
              const online = Boolean(onlineUserIds[u.id] || u.isOnline)
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    tab === 'direct' ? handleStartDirect(u) : toggleSelect(u.id)
                  }
                  className={`w-full flex items-center justify-between p-2.5 rounded-2xl transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800'
                      : 'hover:bg-gray-50 dark:hover:bg-gray-800/70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={u.avatar} name={u.username} size="md" isOnline={online} />
                    <div className="text-left min-w-0">
                      <p className="text-sm font-bold text-gray-900 dark:text-gray-100 truncate">
                        {u.username}
                      </p>
                      <p className="text-xs text-gray-400 truncate flex items-center gap-1">
                        {u.publicKeyJwk && (
                          <Lock className="w-3 h-3 text-emerald-500 shrink-0" />
                        )}
                        <span className="truncate">{u.bio || u.email}</span>
                      </p>
                    </div>
                  </div>
                  {tab === 'group' && (
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                        isSelected
                          ? 'bg-purple-600 border-purple-600 text-white'
                          : 'border-gray-300 dark:border-gray-600'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" />}
                    </div>
                  )}
                </button>
              )
            })
          )}
        </div>

        {tab === 'group' && (
          <div className="p-4 border-t border-[#f3f0f7] dark:border-gray-800">
            <button
              type="button"
              disabled={submitting || selectedIds.length === 0 || !groupName.trim()}
              onClick={handleCreateGroup}
              className="w-full py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer"
            >
              {submitting
                ? 'Creating Encrypted Group...'
                : `Create Group (${selectedIds.length} selected)`}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
