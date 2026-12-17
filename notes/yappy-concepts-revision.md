# Yappy — End-to-End Engineering & Concept Revision Notes

A concise, interview-ready guide covering every architecture decision, protocol, and browser API implemented in **Yappy**.

---

## 1. End-to-End Encryption (Web Crypto API + IndexedDB)

**Files:** [`cryptoService.js`](../frontend/src/services/cryptoService.js), [`db.js`](../frontend/src/utils/db.js)

### How it works step-by-step
1. **Identity Keypair Generation (`ECDH P-256`)**
   - On first login, each browser generates an elliptic-curve Diffie-Hellman keypair using `window.crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey', 'deriveBits'])`.
   - Both keys are exported via `exportKey('jwk', ...)` into **JSON Web Key (JWK)** objects and saved in IndexedDB (`yappy-offline-db` -> `keys` store).
   - **Golden Rule:** Only the **public JWK** (`publicKeyJwk`) and its SHA-256 **fingerprint** are sent to `PUT /api/users/me/public-key`. The **private JWK never leaves the user's device**.

2. **Shared Secret Derivation (`ECDH` -> `HKDF` -> `AES-GCM 256-bit`)**
   - Because ECDH is symmetric ($a \cdot G \cdot b = b \cdot G \cdot a$), Peer A's `(privateA, publicB)` produces the exact same 256-bit shared secret as Peer B's `(privateB, publicA)`.
   - We feed those 256 bits into **HKDF (SHA-256)** with `info = conversationId` to derive a unique **AES-GCM (256-bit)** key per conversation, export it as a JWK, and cache it in IndexedDB.

3. **Authenticated Encryption (`AES-GCM`)**
   - Every message generates a fresh random **96-bit (12-byte) IV** (`crypto.getRandomValues(new Uint8Array(12))`).
   - **Never reuse an IV with the same AES-GCM key** — reusing an IV leaks XOR differences between plaintexts and breaks authentication tags.
   - Server stores `{ isEncrypted: true, ciphertext, iv, encryption: { algorithm: 'AES-GCM', curve: 'P-256', senderPublicKeyJwk } }` with `content: ""`. Plaintext never leaves user devices.

4. **Group E2EE Key Wrapping**
   - Group creator generates one random 256-bit AES-GCM group key.
   - That group key is wrapped (encrypted) individually for each member using a 1:1 ECDH+HKDF wrapping key, and stored in `Conversation.encryptedGroupKeys`.

5. **Safety Numbers**
   - Computed locally via `SHA-256(sort(pubKeyA, pubKeyB))` so two users can visually compare 24 digits in the Info Drawer to detect Man-in-the-Middle (MitM) key substitution.

---

## 2. Real-Time Messaging, Presence & Socket.IO

**Files:** [`backend/socket/index.js`](../backend/socket/index.js), [`chatService.js`](../backend/services/chatService.js), [`useChatStore.js`](../frontend/src/store/useChatStore.js)

### Key Concepts
- **Session-Authenticated Handshake (`io.use`)**: Socket.IO reads the Better Auth HTTP cookie from `socket.handshake.headers` and verifies it via `auth.api.getSession()`. Unauthenticated sockets are rejected before connecting.
- **Rooms Strategy**:
  - `user:<userId>`: personal room for direct notifications, new conversations, and WebRTC call signaling across all open tabs.
  - `conv:<conversationId>`: conversation room for live messages, typing indicators, pins, reactions, and read receipts.
- **Multi-Tab Presence (`Map<userId, Set<socketId>>`)**:
  - Storing a `Set` of `socketId`s per user prevents closing one browser tab from falsely marking the user offline while another tab is open.
  - DB (`User.isOnline`, `User.lastSeen`) is only written on `0 -> 1` (first connect) and `1 -> 0` (last disconnect). Heartbeats (`presence:heartbeat`) keep connections alive in memory without hammering MongoDB.
- **Message Delivery Lifecycle**:
  1. **Optimistic UI**: Client assigns a UUID `clientMessageId` and renders immediately with `sending` or `queued`.
  2. **Idempotency**: Server deduplicates `(conversationId, clientMessageId)` so retries or Background Sync never create duplicate messages.
  3. **Receipts**: Single check (`sent`), double grey check (`deliveredTo`), double purple check (`readBy` emitted via `conversation:read`).
- **Extended Presence**: `typing:start` carries `activity: 'typing' | 'recording' | 'uploading'`.

---

## 3. Peer-to-Peer Voice, Video & Screen Sharing (WebRTC)

**Files:** [`useCallStore.js`](../frontend/src/store/useCallStore.js), [`CallOverlay.jsx`](../frontend/src/components/CallOverlay.jsx)

### Call Signaling & Media Flow
1. **Why Socket.IO is still needed**: WebRTC moves audio/video peer-to-peer, but peers do not know each other's IP/ports or codecs beforehand. Socket.IO acts as the **signaling channel** for:
   - `call:initiate` -> `call:incoming` -> `call:accept` / `call:reject`
   - **SDP Offer / Answer** (`call:offer`, `call:answer`) — negotiates codecs, media directions, and DTLS fingerprints.
   - **ICE Candidates** (`call:ice-candidate`) — discovers reachable network paths using **STUN** (`stun.l.google.com:19302`). *(Note: strict corporate symmetric NATs require a TURN relay in production).*
2. **ICE Candidate Queueing**: Network candidates can arrive before `setRemoteDescription()` completes. `useCallStore` buffers them in `pendingCandidates` and flushes right after `setRemoteDescription()`.
3. **Synchronized Toggles & Screen Sharing**:
   - Mic/cam buttons toggle `track.enabled` AND emit `call:media-state` so the remote peer sees live `Muted` / `Screen Sharing` badges.
   - Screen sharing uses `getDisplayMedia()` and swaps the outbound video stream in-place via `RTCRtpSender.replaceTrack(screenTrack)` without tearing down the peer connection (renegotiating only if upgrading an audio-only call).
4. **Local Call History**: Every call writes a structured log (`direction`, `callType`, `status`, `durationSeconds`, `hadScreenShare`) to IndexedDB `call-history`.

---

## 4. Better Auth & Embedded WebView Reliability

**Files:** [`backend/config/auth.js`](../backend/config/auth.js), [`AuthContext.jsx`](../frontend/src/context/AuthContext.jsx)

- **Multi-Provider Auth**: Email/Password (`username()` plugin), Google OAuth, and GitHub OAuth.
- **30-Day Persistent Sessions**: `session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 }` with `cookieCache` enabled.
- **Partitioned Cookies (CHIPS)**: When `useSecureCookies` is true, `defaultCookieAttributes` sets `{ sameSite: 'none', secure: true, partitioned: true }`. Partitioned cookies prevent third-party cookie blocking inside embedded mobile WebViews and iframes.
- **Local Session Caching**: `AuthContext` caches normalized user metadata in `localStorage` (`yappy_cached_user_v1`) so mobile reloads and offline PWA launches render immediately without flashing logged-out.

---

## 5. Security & Media Pipeline

**Files:** [`app.js`](../backend/app.js), [`upload.js`](../backend/middleware/upload.js), [`uploadController.js`](../backend/controllers/uploadController.js), [`sanitize.js`](../backend/utils/sanitize.js), [`socketRateLimit.js`](../backend/middleware/socketRateLimit.js)

- **Cloudinary via Multer**: `multer.memoryStorage()` enforces a 20MB limit and strict MIME whitelist, then streams buffers directly to Cloudinary (`cloudinary.uploader.upload_stream`). Falls back cleanly to `/uploads` disk storage in local dev without credentials.
- **Defense in Depth**:
  - `helmet()` security headers (`crossOriginResourcePolicy: 'cross-origin'` for media loading).
  - Tiered `express-rate-limit` (global, strict auth, upload) + sliding-window Socket.IO per-user rate limiter.
  - Recursive prototype-pollution guard (`__proto__`, `constructor`, `prototype`) + `xss` sanitization + **Zod** schema validation.

---

## 6. Offline-First & PWA Architecture

**Files:** [`sw.js`](../frontend/public/sw.js), [`db.js`](../frontend/src/utils/db.js), [`pushController.js`](../backend/controllers/pushController.js)

- **IndexedDB v2 Stores**: `offline-actions`, `keys`, `conversations`, `messages`, `call-history`.
- **Service Worker Strategies**:
  - **Network-First** for HTML navigations (fallback to cached `/` or `/offline.html`).
  - **Cache-First** for hashed `/assets/*` bundles.
  - **Bypass** for `/api/*` and `/socket.io/*`.
  - **Background Sync (`sync` event)**: Notifies clients via `postMessage({ type: 'FLUSH_OFFLINE_QUEUE' })` when connectivity returns.
- **Privacy-Preserving Web Push**: Offline recipients receive VAPID Web Push notifications reading `"Sent an encrypted message"` so message contents are never exposed to push relay servers (FCM/APNS).
