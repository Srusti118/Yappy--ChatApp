import { getKeyRecord, putKeyRecord } from '../utils/db'

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return window.btoa(binary)
}

function base64ToUint8Array(base64) {
  const binary = window.atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export async function computeKeyFingerprint(publicKeyJwk) {
  if (!publicKeyJwk?.x || !publicKeyJwk?.y) return ''
  const data = textEncoder.encode(`${publicKeyJwk.crv || 'P-256'}:${publicKeyJwk.x}:${publicKeyJwk.y}`)
  const digest = await window.crypto.subtle.digest('SHA-256', data)
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('')
  return hex.match(/.{1,4}/g)?.join('-') || hex
}

export async function computeSafetyNumber(jwkA, jwkB) {
  if (!jwkA?.x || !jwkB?.x) return ''
  const pair = [`${jwkA.x}:${jwkA.y}`, `${jwkB.x}:${jwkB.y}`].sort().join('|')
  const digest = await window.crypto.subtle.digest('SHA-256', textEncoder.encode(pair))
  const digits = Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => String(b % 100).padStart(2, '0'))
    .join('')
  return digits.match(/.{1,4}/g)?.join(' ') || digits
}

/**
 * Generates or loads the user's ECDH (P-256) identity keypair stored as JWK records in IndexedDB.
 * Private JWK stays exclusively on the user's device.
 */
export async function ensureIdentityKeys(userId) {
  if (!userId || !window.crypto?.subtle) return null

  const storageId = `identity:${userId}`
  const existing = await getKeyRecord(storageId)
  if (existing?.publicKeyJwk && existing?.privateKeyJwk) {
    return existing
  }

  const keyPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  )

  const [publicKeyJwk, privateKeyJwk] = await Promise.all([
    window.crypto.subtle.exportKey('jwk', keyPair.publicKey),
    window.crypto.subtle.exportKey('jwk', keyPair.privateKey),
  ])

  const fingerprint = await computeKeyFingerprint(publicKeyJwk)
  const record = {
    id: storageId,
    userId,
    publicKeyJwk,
    privateKeyJwk,
    fingerprint,
    createdAt: new Date().toISOString(),
  }

  await putKeyRecord(record)
  return record
}

async function importEcdhPrivateKey(privateKeyJwk) {
  return window.crypto.subtle.importKey(
    'jwk',
    privateKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits']
  )
}

async function importEcdhPublicKey(publicKeyJwk) {
  return window.crypto.subtle.importKey(
    'jwk',
    publicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )
}

async function importAesKeyFromJwk(keyJwk) {
  return window.crypto.subtle.importKey(
    'jwk',
    keyJwk,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )
}

/**
 * Derives a conversation-scoped AES-GCM-256 key from ECDH (P-256) shared bits + HKDF,
 * and caches the resulting AES key as a serialized JWK record in IndexedDB.
 */
export async function deriveConversationAesKey(userId, peerPublicKeyJwk, contextId) {
  if (!userId || !peerPublicKeyJwk?.x || !peerPublicKeyJwk?.y) return null

  const cacheId = `conv:${userId}:${contextId}:${peerPublicKeyJwk.x.slice(0, 12)}`
  const cached = await getKeyRecord(cacheId)
  if (cached?.keyJwk) {
    return importAesKeyFromJwk(cached.keyJwk)
  }

  const identity = await ensureIdentityKeys(userId)
  if (!identity) return null

  const [privateKey, peerPublicKey] = await Promise.all([
    importEcdhPrivateKey(identity.privateKeyJwk),
    importEcdhPublicKey(peerPublicKeyJwk),
  ])

  const sharedBits = await window.crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    privateKey,
    256
  )

  const hkdfBaseKey = await window.crypto.subtle.importKey(
    'raw',
    sharedBits,
    'HKDF',
    false,
    ['deriveKey']
  )

  const aesKey = await window.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: textEncoder.encode('yappy-e2ee-v1'),
      info: textEncoder.encode(String(contextId)),
    },
    hkdfBaseKey,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )

  const keyJwk = await window.crypto.subtle.exportKey('jwk', aesKey)
  await putKeyRecord({
    id: cacheId,
    keyJwk,
    contextId,
    updatedAt: new Date().toISOString(),
  })

  return aesKey
}

/**
 * Generates a fresh AES-GCM-256 group key and wraps it per member using ECDH + AES-GCM.
 */
export async function createEncryptedGroupKeys(creatorUserId, membersWithKeys, groupContextId = 'group-init') {
  const identity = await ensureIdentityKeys(creatorUserId)
  if (!identity) return { groupKey: null, encryptedGroupKeys: [] }

  const groupKey = await window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )
  const groupKeyJwk = await window.crypto.subtle.exportKey('jwk', groupKey)
  const groupKeyJson = JSON.stringify(groupKeyJwk)

  const encryptedGroupKeys = []

  for (const member of membersWithKeys) {
    const pubJwk = member.id === creatorUserId
      ? identity.publicKeyJwk
      : member.publicKeyJwk
    if (!pubJwk?.x || !pubJwk?.y) continue

    const wrapKey = await deriveConversationAesKey(
      creatorUserId,
      pubJwk,
      `wrap:${groupContextId}:${member.id}`
    )
    if (!wrapKey) continue

    const iv = window.crypto.getRandomValues(new Uint8Array(12))
    const wrappedBuffer = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      wrapKey,
      textEncoder.encode(groupKeyJson)
    )

    encryptedGroupKeys.push({
      userId: member.id,
      wrappedKey: arrayBufferToBase64(wrappedBuffer),
      iv: arrayBufferToBase64(iv.buffer),
      senderPublicKeyJwk: identity.publicKeyJwk,
      keyVersion: 1,
    })
  }

  return { groupKey, groupKeyJwk, encryptedGroupKeys }
}

/**
 * Unwraps a group's AES-GCM-256 key for the current user and stores it as JWK in IndexedDB.
 */
export async function getOrUnwrapGroupAesKey(userId, conversation) {
  if (!userId || !conversation?.id) return null

  const storageId = `group:${userId}:${conversation.id}:v${conversation.keyVersion || 1}`
  const cached = await getKeyRecord(storageId)
  if (cached?.keyJwk) {
    return importAesKeyFromJwk(cached.keyJwk)
  }

  const entry = (conversation.encryptedGroupKeys || []).find((k) => k.userId === userId)
  if (!entry?.wrappedKey || !entry?.iv || !entry?.senderPublicKeyJwk) {
    return null
  }

  const unwrapKey = await deriveConversationAesKey(
    userId,
    entry.senderPublicKeyJwk,
    `wrap:group-init:${userId}`
  )
  if (!unwrapKey) return null

  try {
    const plainBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToUint8Array(entry.iv) },
      unwrapKey,
      base64ToUint8Array(entry.wrappedKey)
    )
    const keyJwk = JSON.parse(textDecoder.decode(plainBuffer))
    await putKeyRecord({
      id: storageId,
      keyJwk,
      conversationId: conversation.id,
      updatedAt: new Date().toISOString(),
    })
    return importAesKeyFromJwk(keyJwk)
  } catch {
    return null
  }
}

export async function cacheGroupKeyJwk(userId, conversationId, keyJwk, keyVersion = 1) {
  const storageId = `group:${userId}:${conversationId}:v${keyVersion}`
  await putKeyRecord({
    id: storageId,
    keyJwk,
    conversationId,
    updatedAt: new Date().toISOString(),
  })
}

/**
 * Encrypts plaintext string with AES-GCM-256 and a random 96-bit IV.
 */
export async function encryptWithAesGcm(aesKey, plaintext) {
  const iv = window.crypto.getRandomValues(new Uint8Array(12))
  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    textEncoder.encode(plaintext)
  )

  return {
    ciphertext: arrayBufferToBase64(cipherBuffer),
    iv: arrayBufferToBase64(iv.buffer),
  }
}

/**
 * Decrypts AES-GCM-256 ciphertext using the derived key.
 */
export async function decryptWithAesGcm(aesKey, ciphertextB64, ivB64) {
  try {
    const plainBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToUint8Array(ivB64) },
      aesKey,
      base64ToUint8Array(ciphertextB64)
    )
    return {
      ok: true,
      text: textDecoder.decode(plainBuffer),
    }
  } catch {
    return {
      ok: false,
      text: 'Encrypted message (key unavailable on this device)',
    }
  }
}

/**
 * High-level helper to resolve the AES-GCM-256 key for any conversation (1:1 or group).
 */
export async function resolveConversationAesKey(currentUserId, conversation, overridePeerKeyJwk = null) {
  if (!currentUserId || !conversation) return null

  if (conversation.isGroup) {
    return getOrUnwrapGroupAesKey(currentUserId, conversation)
  }

  const peer = (conversation.memberProfiles || []).find((m) => m.id !== currentUserId)
    || (conversation.memberProfiles || [])[0]
  const peerPublicKeyJwk = overridePeerKeyJwk || peer?.publicKeyJwk

  if (!peerPublicKeyJwk) return null

  return deriveConversationAesKey(currentUserId, peerPublicKeyJwk, conversation.id)
}

/**
 * Decrypts a single message object cleanly, preserving non-encrypted/deleted messages.
 */
export async function decryptMessageObject(currentUserId, conversation, message) {
  if (!message) return message
  if (message.deletedForEveryone) {
    return { ...message, decryptedText: 'This message was deleted' }
  }
  if (!message.isEncrypted || !message.ciphertext || !message.iv) {
    return { ...message, decryptedText: message.content || '' }
  }

  // Determine the ECDH peer public key for 1:1 chats:
  // If we sent it, use the recipient's current publicKeyJwk; if peer sent it, prefer senderPublicKeyJwk attached to message!
  let overrideKey = null
  if (!conversation?.isGroup && message.senderId !== currentUserId && message.encryption?.senderPublicKeyJwk) {
    overrideKey = message.encryption.senderPublicKeyJwk
  }

  let decryptedText = 'Encrypted message (key unavailable)'
  const aesKey = await resolveConversationAesKey(currentUserId, conversation, overrideKey)
  if (aesKey) {
    const result = await decryptWithAesGcm(aesKey, message.ciphertext, message.iv)
    decryptedText = result.text
  }

  let decryptedReplyPreview = message.replyTo?.preview || ''
  if (message.replyTo?.isEncrypted && message.replyTo?.ciphertext && message.replyTo?.iv && aesKey) {
    const replyRes = await decryptWithAesGcm(aesKey, message.replyTo.ciphertext, message.replyTo.iv)
    if (replyRes.ok) decryptedReplyPreview = replyRes.text
  }

  return {
    ...message,
    decryptedText,
    replyTo: message.replyTo
      ? { ...message.replyTo, decryptedPreview: decryptedReplyPreview }
      : null,
  }
}
