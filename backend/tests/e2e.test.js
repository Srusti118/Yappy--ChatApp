import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import net from 'node:net'
import mongoose from 'mongoose'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { io: ioClient } = require('../../frontend/node_modules/socket.io-client/build/cjs/index.js')

const MONGOD_EXE = 'C:\\Program Files\\MongoDB\\Server\\8.2\\bin\\mongod.exe'
const TEST_MONGO_PORT = 27099

function waitForPort(port, timeoutMs = 15000) {
  const start = Date.now()
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.createConnection({ host: '127.0.0.1', port })
      socket.on('connect', () => {
        socket.end()
        resolve()
      })
      socket.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for port ${port}`))
        } else {
          setTimeout(attempt, 200)
        }
      })
    }
    attempt()
  })
}

async function generateEcdhJwkPair() {
  const pair = await globalThis.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  )
  const publicKeyJwk = await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey)
  const privateKeyJwk = await globalThis.crypto.subtle.exportKey('jwk', pair.privateKey)
  return { publicKeyJwk, privateKeyJwk }
}

async function deriveAesKey(privateKeyJwk, peerPublicKeyJwk, contextId) {
  const enc = new TextEncoder()
  const priv = await globalThis.crypto.subtle.importKey(
    'jwk',
    privateKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  )
  const pub = await globalThis.crypto.subtle.importKey(
    'jwk',
    peerPublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: 'ECDH', public: pub },
    priv,
    256
  )
  const hkdf = await globalThis.crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey'])
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode('yappy-e2ee-v1'),
      info: enc.encode(contextId),
    },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )
}

async function encryptText(aesKey, plaintext) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const cipher = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    new TextEncoder().encode(plaintext)
  )
  return {
    ciphertext: Buffer.from(cipher).toString('base64'),
    iv: Buffer.from(iv).toString('base64'),
  }
}

async function decryptText(aesKey, ciphertextB64, ivB64) {
  const plain = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: Buffer.from(ivB64, 'base64') },
    aesKey,
    Buffer.from(ciphertextB64, 'base64')
  )
  return new TextDecoder().decode(plain)
}

function extractCookieHeader(res) {
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  return setCookies.map((c) => c.split(';')[0]).join('; ')
}

test('Yappy End-to-End API, E2EE, Socket.IO, Upload & WebRTC Signaling Suite', async (t) => {
  const tmpDbDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yappy-mongo-'))
  let mongodLogs = ''
  const mongod = spawn(MONGOD_EXE, [
    '--dbpath',
    tmpDbDir,
    '--port',
    String(TEST_MONGO_PORT),
    '--bind_ip',
    '127.0.0.1',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })
  mongod.stdout.on('data', (d) => { mongodLogs += d.toString() })
  mongod.stderr.on('data', (d) => { mongodLogs += d.toString() })

  let httpServer
  let baseUrl
  let aliceSocket
  let bobSocket

  t.after(async () => {
    aliceSocket?.disconnect()
    bobSocket?.disconnect()
    await new Promise((r) => (httpServer ? httpServer.close(r) : r()))
    await mongoose.disconnect().catch(() => {})
    mongod.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 400))
    await fs.rm(tmpDbDir, { recursive: true, force: true }).catch(() => {})
  })

  try {
    await waitForPort(TEST_MONGO_PORT)
  } catch (err) {
    throw new Error(`${err.message}\nmongod output:\n${mongodLogs.slice(-1500)}`)
  }

  process.env.MONGODB_URI = `mongodb://127.0.0.1:${TEST_MONGO_PORT}/yappy_test`
  process.env.BETTER_AUTH_SECRET = 'yappy-e2e-test-secret-key-32-chars-min'
  process.env.NODE_ENV = 'test'
  process.env.FRONTEND_URL = 'http://localhost:5173'

  const { default: connectDb } = await import('../config/db.js')
  await connectDb()

  const { default: app } = await import('../app.js')
  const { initializeSocket } = await import('../socket/index.js')
  const { default: Message } = await import('../models/messageModel.js')

  httpServer = http.createServer(app)
  initializeSocket(httpServer, app)
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
  const { port } = httpServer.address()
  baseUrl = `http://127.0.0.1:${port}`

  let aliceCookie = ''
  let bobCookie = ''
  let charlieCookie = ''
  let aliceId = ''
  let bobId = ''
  let charlieId = ''
  let aliceKeys
  let bobKeys
  let directConvId = ''

  await t.test('1. Health check, auth providers, and unauthenticated protection', async () => {
    const health = await fetch(`${baseUrl}/`)
    assert.equal(health.status, 200)
    const healthBody = await health.json()
    assert.equal(healthBody.status, 'ok')

    const providers = await fetch(`${baseUrl}/api/auth/providers`)
    assert.equal(providers.status, 200)
    const provBody = await providers.json()
    assert.equal(typeof provBody.providers.google, 'boolean')
    assert.equal(typeof provBody.providers.github, 'boolean')

    const unauth = await fetch(`${baseUrl}/api/users/me`)
    assert.equal(unauth.status, 401)
  })

  await t.test('2. Better Auth Email/Password signup & 30-day session cookies', async () => {
    const signUpUser = async (email, username) => {
      const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
        body: JSON.stringify({
          email,
          username,
          name: username,
          password: 'Password123!',
        }),
      })
      assert.equal(res.status, 200)
      const data = await res.json()
      const cookie = extractCookieHeader(res)
      assert.ok(cookie.includes('better-auth.session_token'))
      return { id: data.user.id, cookie }
    }

    const alice = await signUpUser('alice@yappy.app', 'alice')
    const bob = await signUpUser('bob@yappy.app', 'bob')
    const charlie = await signUpUser('charlie@yappy.app', 'charlie')

    aliceId = alice.id
    aliceCookie = alice.cookie
    bobId = bob.id
    bobCookie = bob.cookie
    charlieId = charlie.id
    charlieCookie = charlie.cookie
  })

  await t.test('3. Publish ECDH P-256 public JWKs & verify XSS sanitization', async () => {
    aliceKeys = await generateEcdhJwkPair()
    bobKeys = await generateEcdhJwkPair()

    const resA = await fetch(`${baseUrl}/api/users/me/public-key`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        publicKeyJwk: aliceKeys.publicKeyJwk,
        keyFingerprint: 'ALICE-FP-1234',
      }),
    })
    assert.equal(resA.status, 200)

    const resB = await fetch(`${baseUrl}/api/users/me/public-key`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({
        publicKeyJwk: bobKeys.publicKeyJwk,
        keyFingerprint: 'BOB-FP-5678',
      }),
    })
    assert.equal(resB.status, 200)

    // XSS sanitization check on profile bio
    const bioRes = await fetch(`${baseUrl}/api/users/me`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ bio: '<script>alert("xss")</script>Hello Yappy' }),
    })
    assert.equal(bioRes.status, 200)
    const bioBody = await bioRes.json()
    assert.equal(bioBody.user.bio, 'Hello Yappy')
  })

  await t.test('4. Socket.IO auth, presence, E2EE 1:1 messaging, receipts & reactions', async () => {
    aliceSocket = ioClient(baseUrl, {
      extraHeaders: { Cookie: aliceCookie, Origin: 'http://localhost:5173' },
      transports: ['websocket'],
    })
    bobSocket = ioClient(baseUrl, {
      extraHeaders: { Cookie: bobCookie, Origin: 'http://localhost:5173' },
      transports: ['websocket'],
    })

    await Promise.all([
      new Promise((resolve, reject) => {
        aliceSocket.on('connect', resolve)
        aliceSocket.on('connect_error', reject)
      }),
      new Promise((resolve, reject) => {
        bobSocket.on('connect', resolve)
        bobSocket.on('connect_error', reject)
      }),
    ])

    // Create 1:1 direct conversation
    const convRes = await fetch(`${baseUrl}/api/conversations/direct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ targetUserId: bobId }),
    })
    assert.equal(convRes.status, 200)
    const convData = await convRes.json()
    directConvId = convData.conversation.id
    assert.equal(convData.conversation.members.length, 2)

    await new Promise((resolve) => {
      aliceSocket.emit('conversation:join', { conversationId: directConvId }, resolve)
    })
    await new Promise((resolve) => {
      bobSocket.emit('conversation:join', { conversationId: directConvId }, resolve)
    })

    // Derive shared AES-GCM-256 keys independently on Alice and Bob
    const aliceAesKey = await deriveAesKey(
      aliceKeys.privateKeyJwk,
      bobKeys.publicKeyJwk,
      directConvId
    )
    const bobAesKey = await deriveAesKey(
      bobKeys.privateKeyJwk,
      aliceKeys.publicKeyJwk,
      directConvId
    )

    const secretText = 'Secret yappy hello! Plaintext never leaves client.'
    const encrypted = await encryptText(aliceAesKey, secretText)

    const bobReceivedPromise = new Promise((resolve) => {
      bobSocket.once('message:new', resolve)
    })

    const ack = await new Promise((resolve) => {
      aliceSocket.emit(
        'message:send',
        {
          conversationId: directConvId,
          clientMessageId: 'cli-msg-001',
          type: 'text',
          isEncrypted: true,
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          encryption: {
            algorithm: 'AES-GCM',
            curve: 'P-256',
            keyVersion: 1,
            senderPublicKeyJwk: aliceKeys.publicKeyJwk,
          },
        },
        resolve
      )
    })

    assert.equal(ack.ok, true)
    assert.equal(ack.message.isEncrypted, true)
    assert.equal(ack.message.content, '')

    // Verify zero plaintext in MongoDB
    const dbMsg = await Message.findById(ack.message.id)
    assert.equal(dbMsg.content, '')
    assert.equal(dbMsg.ciphertext, encrypted.ciphertext)

    // Verify Bob receives and decrypts in real time
    const receivedByBob = await bobReceivedPromise
    const decryptedByBob = await decryptText(bobAesKey, receivedByBob.ciphertext, receivedByBob.iv)
    assert.equal(decryptedByBob, secretText)

    // Verify idempotent deduplication via REST fallback
    const dupRes = await fetch(`${baseUrl}/api/messages/${directConvId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        clientMessageId: 'cli-msg-001',
        type: 'text',
        isEncrypted: true,
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
      }),
    })
    assert.equal(dupRes.status, 200)
    const dupBody = await dupRes.json()
    assert.equal(dupBody.deduplicated, true)

    // Verify Bob unread count & read receipt reset
    const bobConvs = await (
      await fetch(`${baseUrl}/api/conversations`, { headers: { Cookie: bobCookie } })
    ).json()
    const directForBob = bobConvs.conversations.find((c) => c.id === directConvId)
    assert.equal(directForBob.unreadCount, 1)

    const readReceiptPromise = new Promise((resolve) => {
      aliceSocket.once('message:read-receipt', resolve)
    })
    bobSocket.emit('conversation:read', { conversationId: directConvId })
    const readReceipt = await readReceiptPromise
    assert.equal(readReceipt.userId, bobId)

    // Verify typing indicator
    const typingPromise = new Promise((resolve) => {
      bobSocket.once('typing:update', resolve)
    })
    aliceSocket.emit('typing:start', {
      conversationId: directConvId,
      activity: 'recording',
      username: 'alice',
    })
    const typingEvt = await typingPromise
    assert.equal(typingEvt.isTyping, true)
    assert.equal(typingEvt.activity, 'recording')

    // Verify reaction, pin, edit, delete
    const reactAck = await new Promise((resolve) => {
      bobSocket.emit('message:react', { messageId: ack.message.id, emoji: '🔥' }, resolve)
    })
    assert.equal(reactAck.ok, true)
    assert.equal(reactAck.message.reactions.length, 1)

    const pinAck = await new Promise((resolve) => {
      aliceSocket.emit('message:pin', { messageId: ack.message.id }, resolve)
    })
    assert.equal(pinAck.ok, true)
    assert.equal(pinAck.message.isPinned, true)

    const updatedEnc = await encryptText(aliceAesKey, 'Edited encrypted message')
    const editAck = await new Promise((resolve) => {
      aliceSocket.emit(
        'message:edit',
        {
          messageId: ack.message.id,
          isEncrypted: true,
          ciphertext: updatedEnc.ciphertext,
          iv: updatedEnc.iv,
        },
        resolve
      )
    })
    assert.equal(editAck.ok, true)
    assert.equal(editAck.message.isEdited, true)

    const delAck = await new Promise((resolve) => {
      aliceSocket.emit(
        'message:delete',
        { messageId: ack.message.id, mode: 'everyone' },
        resolve
      )
    })
    assert.equal(delAck.ok, true)
    assert.equal(delAck.message.deletedForEveryone, true)
  })

  await t.test('5. Group chat creation, admin controls & membership', async () => {
    const createRes = await fetch(`${baseUrl}/api/conversations/group`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        name: 'Yappy Builders',
        description: 'Core engineering group',
        memberIds: [bobId],
      }),
    })
    assert.equal(createRes.status, 201)
    const { conversation: group } = await createRes.json()
    assert.equal(group.isGroup, true)
    assert.equal(group.admins.includes(aliceId), true)

    // Non-admin Bob cannot add Charlie
    const nonAdminAdd = await fetch(`${baseUrl}/api/conversations/${group.id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({ memberIds: [charlieId] }),
    })
    assert.equal(nonAdminAdd.status, 403)

    // Admin Alice adds Charlie & promotes Bob
    const addRes = await fetch(`${baseUrl}/api/conversations/${group.id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ memberIds: [charlieId] }),
    })
    assert.equal(addRes.status, 200)
    const addedBody = await addRes.json()
    assert.equal(addedBody.conversation.members.length, 3)

    const promoRes = await fetch(`${baseUrl}/api/conversations/${group.id}/admins`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ memberId: bobId, isAdmin: true }),
    })
    assert.equal(promoRes.status, 200)

    // Charlie leaves group
    const leaveRes = await fetch(
      `${baseUrl}/api/conversations/${group.id}/members/${charlieId}`,
      { method: 'DELETE', headers: { Cookie: charlieCookie } }
    )
    assert.equal(leaveRes.status, 200)
  })

  await t.test('6. Multer file upload validation & storage', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = new FormData()
    form.append('file', new Blob([pngBytes], { type: 'image/png' }), 'avatar.png')

    const uploadRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Cookie: aliceCookie },
      body: form,
    })
    assert.equal(uploadRes.status, 201)
    const uploadBody = await uploadRes.json()
    assert.equal(uploadBody.file.resourceType, 'image')
    assert.ok(uploadBody.file.url)

    // Clean up local uploaded file
    if (uploadBody.file.storage === 'local') {
      const uploadedPath = path.resolve(
        process.cwd(),
        'backend/uploads',
        uploadBody.file.publicId
      )
      await fs.unlink(uploadedPath).catch(() => {})
    }

    // Disallowed MIME type rejected
    const badForm = new FormData()
    badForm.append('file', new Blob(['#!/bin/sh'], { type: 'application/x-sh' }), 'bad.sh')
    const badRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Cookie: aliceCookie },
      body: badForm,
    })
    assert.equal(badRes.status, 400)
  })

  await t.test('7. WebRTC Socket.IO signaling & synchronized media state', async () => {
    const incomingPromise = new Promise((resolve) => {
      bobSocket.once('call:incoming', resolve)
    })

    const initAck = await new Promise((resolve) => {
      aliceSocket.emit(
        'call:initiate',
        {
          callId: 'webrtc-call-1',
          conversationId: directConvId,
          targetUserId: bobId,
          callType: 'video',
        },
        resolve
      )
    })
    assert.equal(initAck.ok, true)

    const incoming = await incomingPromise
    assert.equal(incoming.callId, 'webrtc-call-1')
    assert.equal(incoming.callType, 'video')

    const acceptedPromise = new Promise((resolve) => {
      aliceSocket.once('call:accepted', resolve)
    })
    bobSocket.emit('call:accept', {
      callId: 'webrtc-call-1',
      conversationId: directConvId,
      targetUserId: aliceId,
    })
    const accepted = await acceptedPromise
    assert.equal(accepted.byUserId, bobId)

    const offerPromise = new Promise((resolve) => {
      bobSocket.once('call:offer', resolve)
    })
    aliceSocket.emit('call:offer', {
      callId: 'webrtc-call-1',
      targetUserId: bobId,
      offer: { type: 'offer', sdp: 'v=0\r\n' },
    })
    const offer = await offerPromise
    assert.equal(offer.offer.type, 'offer')

    const mediaStatePromise = new Promise((resolve) => {
      bobSocket.once('call:media-state', resolve)
    })
    aliceSocket.emit('call:media-state', {
      callId: 'webrtc-call-1',
      targetUserId: bobId,
      isMuted: true,
      isCameraOff: false,
      isScreenSharing: true,
    })
    const mediaState = await mediaStatePromise
    assert.equal(mediaState.isMuted, true)
    assert.equal(mediaState.isScreenSharing, true)

    // Verify real-time user directory broadcast when another user updates their public key
    const dirPromise = new Promise((resolve) => {
      aliceSocket.once('user:directory-updated', resolve)
    })
    const bobKeyUpdRes = await fetch(`${baseUrl}/api/users/me/public-key`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({
        publicKeyJwk: bobKeys.publicKeyJwk,
        keyFingerprint: 'BOB-FP-5678',
      }),
    })
    assert.equal(bobKeyUpdRes.status, 200)
    const dirEvt = await dirPromise
    assert.equal(dirEvt.user.id, bobId)

    const endedPromise = new Promise((resolve) => {
      aliceSocket.once('call:ended', resolve)
    })
    bobSocket.emit('call:end', {
      callId: 'webrtc-call-1',
      targetUserId: aliceId,
      durationSeconds: 12,
    })
    const ended = await endedPromise
    assert.equal(ended.durationSeconds, 12)
  })
})
