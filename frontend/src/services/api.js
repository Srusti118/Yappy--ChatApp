export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000'

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data
}

export const api = {
  // Auth capabilities
  getAuthProviders: () => request('/api/auth/providers'),

  // Users & E2EE Keys
  getMe: () => request('/api/users/me'),
  updateMe: (body) => request('/api/users/me', { method: 'PATCH', body: JSON.stringify(body) }),
  publishPublicKey: (publicKeyJwk, keyFingerprint) =>
    request('/api/users/me/public-key', {
      method: 'PUT',
      body: JSON.stringify({ publicKeyJwk, keyFingerprint }),
    }),
  listUsers: (q = '') => request(`/api/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  getUserById: (userId) => request(`/api/users/${userId}`),

  // Conversations
  listConversations: () => request('/api/conversations'),
  createDirectConversation: (targetUserId) =>
    request('/api/conversations/direct', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    }),
  createGroupConversation: (payload) =>
    request('/api/conversations/group', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateGroup: (id, payload) =>
    request(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  addGroupMembers: (id, payload) =>
    request(`/api/conversations/${id}/members`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeGroupMember: (id, memberId) =>
    request(`/api/conversations/${id}/members/${memberId}`, { method: 'DELETE' }),
  toggleGroupAdmin: (id, memberId, isAdmin) =>
    request(`/api/conversations/${id}/admins`, {
      method: 'PATCH',
      body: JSON.stringify({ memberId, isAdmin }),
    }),
  deleteConversation: (id) =>
    request(`/api/conversations/${id}`, { method: 'DELETE' }),
  markConversationRead: (id) =>
    request(`/api/conversations/${id}/read`, { method: 'POST' }),

  // Messages
  getMessages: (conversationId, before = null, limit = 50) => {
    const params = new URLSearchParams({ limit: String(limit) })
    if (before) params.set('before', before)
    return request(`/api/messages/${conversationId}?${params.toString()}`)
  },
  sendMessageRest: (conversationId, payload) =>
    request(`/api/messages/${conversationId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  editMessageRest: (messageId, payload) =>
    request(`/api/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteMessageRest: (messageId, mode = 'me') =>
    request(`/api/messages/${messageId}?mode=${mode}`, { method: 'DELETE' }),
  reactMessageRest: (messageId, emoji) =>
    request(`/api/messages/${messageId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),
  pinMessageRest: (messageId) =>
    request(`/api/messages/${messageId}/pin`, { method: 'POST' }),

  // Multipart Upload with live progress callback
  uploadFile: (file, onProgress) => {
    return new Promise((resolve, reject) => {
      const formData = new FormData()
      formData.append('file', file)

      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${API_BASE_URL}/api/upload`)
      xhr.withCredentials = true

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && typeof onProgress === 'function') {
          onProgress(Math.round((event.loaded / event.total) * 100))
        }
      }

      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}')
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(parsed.file)
          } else {
            reject(new Error(parsed.error || `Upload failed (${xhr.status})`))
          }
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`))
        }
      }

      xhr.onerror = () => reject(new Error('Network error during file upload'))
      xhr.send(formData)
    })
  },
}
