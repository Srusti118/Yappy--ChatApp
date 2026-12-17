# yappy — happy yapping.

Encrypted real-time messaging, peer-to-peer calling, and offline-first Progressive Web App.

## Key Features
- **End-to-End Encryption (E2EE)**: Client-side Web Crypto API using **ECDH (P-256)** key exchange + **HKDF (SHA-256)** + **AES-GCM (256-bit)** ciphers, with serialized **JWK** keys stored locally in **IndexedDB**.
- **Peer-to-Peer Calling**: Voice calls, video calls, and screen sharing over **WebRTC** with **Socket.IO** signaling, synchronized mic/camera toggles, and local IndexedDB call history logging.
- **Real-Time Chat**: 1:1 and group conversations, typing/recording/uploading indicators, delivery & read receipts, unread counts, message reactions, reply, 15-min edit, delete for me/everyone, pin, forward, in-chat search, and voice notes with waveform playback (`1x` / `1.5x` / `2x`).
- **Media & Security**: **Cloudinary** uploads via **Multer** (with local disk fallback in dev), **Helmet**, HTTP & Socket.IO rate limiting, **Zod** validation, and **XSS** sanitization.
- **Better Auth**: Email/password, Google, and GitHub OAuth with 30-day sessions, **Partitioned cookies** for embedded WebViews, and local session caching.
- **Offline-First PWA**: IndexedDB message queue, Background Sync, Service Worker caching, and VAPID Web Push notifications.

## Quick Start
1. **Backend**:
   ```bash
   cd backend
   cp .env.example .env
   npm install
   npm run dev
   ```
2. **Frontend**:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
3. **API Docs**: Open `http://localhost:3000/api-docs` for Swagger UI.
4. **Health Check**: `GET http://localhost:3000/health` returns DB connection status and uptime.
5. **Concept Revision Notes**: See [notes/yappy-concepts-revision.md](notes/yappy-concepts-revision.md).

## Testing with Multiple Users Locally
Better Auth stores session cookies and E2EE keys per browser profile/origin. To test 2+ users simultaneously on `http://localhost:5173`:
- Open one **normal browser window** (User A) and one **Incognito/Private window** (User B), or use separate browser profiles / browsers.

## Deployment
- **Frontend (Vercel)**: Deploy `frontend/` with `VITE_API_URL` set to your deployed backend URL. `frontend/vercel.json` handles SPA rewrites and Service Worker cache headers.
- **Backend (Render / Railway / Docker)**: Deploy `backend/` using `backend/Dockerfile` or `npm start`. Set:
  - `NODE_ENV=production`
  - `MONGODB_URI` (MongoDB Atlas connection string)
  - `BETTER_AUTH_SECRET` (strong 32+ character secret)
  - `BETTER_AUTH_URL` (public backend URL)
  - `FRONTEND_URL` (deployed frontend URL; comma-separated if multiple)
  - `COOKIE_SAME_SITE=none`, `COOKIE_SECURE=true`, `COOKIE_PARTITIONED=true` (for cross-origin cookie auth)
  - `CLOUDINARY_*` and `VAPID_*` keys for media uploads and web push notifications.
