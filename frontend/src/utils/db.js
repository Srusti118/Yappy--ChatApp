const DB_NAME = 'yappy-offline-db'
const DB_VERSION = 2

const STORES = {
  OFFLINE_ACTIONS: 'offline-actions',
  KEYS: 'keys',
  CONVERSATIONS: 'conversations',
  MESSAGES: 'messages',
  CALL_HISTORY: 'call-history',
}

export const openDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)

    request.onupgradeneeded = (event) => {
      const db = event.target.result

      if (!db.objectStoreNames.contains(STORES.OFFLINE_ACTIONS)) {
        db.createObjectStore(STORES.OFFLINE_ACTIONS, { keyPath: 'id', autoIncrement: true })
      }

      if (!db.objectStoreNames.contains(STORES.KEYS)) {
        db.createObjectStore(STORES.KEYS, { keyPath: 'id' })
      }

      if (!db.objectStoreNames.contains(STORES.CONVERSATIONS)) {
        db.createObjectStore(STORES.CONVERSATIONS, { keyPath: 'id' })
      }

      if (!db.objectStoreNames.contains(STORES.MESSAGES)) {
        const msgStore = db.createObjectStore(STORES.MESSAGES, { keyPath: 'id' })
        msgStore.createIndex('by_conversation', 'conversationId', { unique: false })
      }

      if (!db.objectStoreNames.contains(STORES.CALL_HISTORY)) {
        const callStore = db.createObjectStore(STORES.CALL_HISTORY, { keyPath: 'callId' })
        callStore.createIndex('by_startedAt', 'startedAt', { unique: false })
      }
    }
  })
}

async function runTx(storeName, mode, operation) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const store = tx.objectStore(storeName)
    const req = operation(store)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

// ── Offline Queue ──
export const addOfflineAction = (action) =>
  runTx(STORES.OFFLINE_ACTIONS, 'readwrite', (store) => store.add(action))

export const getOfflineActions = () =>
  runTx(STORES.OFFLINE_ACTIONS, 'readonly', (store) => store.getAll())

export const deleteOfflineAction = (id) =>
  runTx(STORES.OFFLINE_ACTIONS, 'readwrite', (store) => store.delete(id))

export const updateOfflineAction = (action) =>
  runTx(STORES.OFFLINE_ACTIONS, 'readwrite', (store) => store.put(action))

export const clearOfflineActions = () =>
  runTx(STORES.OFFLINE_ACTIONS, 'readwrite', (store) => store.clear())

// ── JWK Key Records (E2EE) ──
export const getKeyRecord = (id) =>
  runTx(STORES.KEYS, 'readonly', (store) => store.get(id))

export const putKeyRecord = (record) =>
  runTx(STORES.KEYS, 'readwrite', (store) => store.put(record))

export const deleteKeyRecord = (id) =>
  runTx(STORES.KEYS, 'readwrite', (store) => store.delete(id))

// ── Offline Conversation Cache ──
export const getCachedConversations = () =>
  runTx(STORES.CONVERSATIONS, 'readonly', (store) => store.getAll())

export const cacheConversations = async (conversations) => {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CONVERSATIONS, 'readwrite')
    const store = tx.objectStore(STORES.CONVERSATIONS)
    for (const conv of conversations) {
      if (conv?.id) store.put(conv)
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

// ── Offline Message Cache ──
export const getCachedMessages = async (conversationId) => {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MESSAGES, 'readonly')
    const store = tx.objectStore(STORES.MESSAGES)
    const index = store.index('by_conversation')
    const req = index.getAll(conversationId)
    req.onsuccess = () => {
      const items = (req.result || []).sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      )
      resolve(items)
    }
    req.onerror = () => reject(req.error)
  })
}

export const cacheMessages = async (messages) => {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MESSAGES, 'readwrite')
    const store = tx.objectStore(STORES.MESSAGES)
    for (const msg of messages) {
      if (msg?.id) store.put(msg)
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export const deleteCachedMessage = (id) =>
  runTx(STORES.MESSAGES, 'readwrite', (store) => store.delete(id))

export const deleteCachedConversation = (id) =>
  runTx(STORES.CONVERSATIONS, 'readwrite', (store) => store.delete(id))

export const deleteCachedMessagesByConversation = async (conversationId) => {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MESSAGES, 'readwrite')
    const store = tx.objectStore(STORES.MESSAGES)
    const index = store.index('by_conversation')
    const req = index.getAllKeys(conversationId)
    req.onsuccess = () => {
      for (const key of req.result || []) {
        store.delete(key)
      }
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

// ── Local Call History Log ──
export const saveCallHistoryEntry = (entry) =>
  runTx(STORES.CALL_HISTORY, 'readwrite', (store) => store.put(entry))

export const getCallHistory = async () => {
  const all = await runTx(STORES.CALL_HISTORY, 'readonly', (store) => store.getAll())
  return (all || []).sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  )
}

export const clearCallHistory = () =>
  runTx(STORES.CALL_HISTORY, 'readwrite', (store) => store.clear())
