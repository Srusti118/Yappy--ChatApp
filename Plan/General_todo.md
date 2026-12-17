# General TODO - ChatApp Project

This document tracks the implementation checklist for the ChatApp project, mapped directly to our multi-phase roadmap.

---

## 🏗️ Phase 0: Base Boilerplate Setup
*Already completed in the initial boilerplate project*

- [x] **Project Scaffolding**: Setup React (Vite) + Tailwind CSS frontend and Node.js + Express backend
- [x] **Database Integration**: Configure MongoDB connection with Mongoose ORM
- [x] **Secure Authentication**: Integrate Better Auth with Email/Password & Google/GitHub OAuth providers
- [x] **Premium UI/UX**: Frosted glassmorphism layout, responsive navigation, and transitions
- [x] **Personalized Customization**: Real-time accent color picker & background wallpaper selection
- [x] **Security Headers**: Setup Helmet, CORS, and basic rate limiting middleware
- [x] **Push Notification Baseline**: Setup client settings/opt-in interface and daily reminder options

---

## 🔐 Phase 1: Authentication & Presence Completion
*Finalizing authentication hooks and adding online/offline presence*

- [x] Connect Better Auth sessions to frontend React Context (`AuthContext`)
- [x] Add Profile Picture upload/management (integrate with settings page)
- [x] Setup Socket.IO connection when user is authenticated
- [x] Track User socket connections to maintain a real-time list of online users

---

## 💬 Phase 2: One-to-One Chat (Real-time)
*Core messaging features using Socket.IO*

- [x] Create `Conversation` and `Message` schemas in MongoDB backend
- [x] Create REST APIs to fetch conversation history and list users
- [x] Implement socket event handlers on backend for joining rooms, sending, and receiving messages
- [x] Implement Socket.IO client in React with optimistic message updates
- [x] Implement Seen/Read receipts and deliver status over socket
- [x] Implement Typing indicators (e.g., `user is typing...` events)
- [x] Integrate user online/offline presence indicator on the chat screen
- [x] Implement Last Seen timestamp for offline users

---

## 👥 Phase 3: Groups Chat
*Expanding chats to support group conversations*

- [x] Update `Conversation` model to support group metadata (isGroup, members, admins, name, avatar)
- [x] Create backend APIs for:
  - [x] Creating groups
  - [x] Adding/removing members
  - [x] Managing group roles (admin permissions)
  - [x] Renaming group & updating group avatar
- [x] Build Group Chat UI frontend components:
  - [x] Create Group Dialog
  - [x] Group Settings / Detail Sidebar (members list, admin controls)
- [x] Update Socket.IO rooms logic to broad-cast group messages to all active members in the room

---

## 📁 Phase 4: File Sharing & Cloud Storage
*Sending media and documents in chats*

- [x] Update `Message` schema to support attachments metadata (file URL, name, size, type)
- [x] Configure Cloud Storage backend integration (Cloudinary with local dev fallback)
- [x] Create backend upload route with security checks (file size limits, mime-type verification)
- [x] Build frontend file dropzone:
  - [x] Drag-and-drop file overlay
  - [x] File selection previewer with progress bar
- [x] Render file attachments properly (image preview, video player cards)

---

## ⚙️ Phase 5: Advanced Message Actions
*WhatsApp/Telegram-style message interactive features*

- [x] **Reply**: Quote another message in a reply preview card
- [x] **Edit**: Edit message content within a time limit (e.g. 15 minutes) and label it as "(edited)"
- [x] **Delete**: Delete messages ("Delete for me" vs "Delete for everyone")
- [x] **Emoji Reactions**: Allow users to click and react to messages with a subset of emojis
- [x] **Pin Messages**: Pin important messages to the top of a conversation window
- [x] **Search**: Add a local search bar in ChatPage to find messages in the current conversation

---

## 🎙️ Phase 6: Voice Notes
*Audio recording and playback inside chat bubbles*

- [x] Implement client-side audio recorder hook using MediaRecorder API
- [x] Add recording indicator UI with timer and cancel slide option
- [x] Integrate waveform visualization for audio messages
- [x] Implement playback controls with 1x/1.5x/2x speed settings

---

## 📱 Phase 7: Offline First
*Local-first architecture and background sync*

- [x] Store messages locally using IndexedDB
- [x] Queue unsent messages and retry automatically when online
- [x] Sync conversations and messages when internet connection returns
- [x] Support offline conversation loading and offline message sending

---

## 🌐 Phase 8: Progressive Web App
*Offline accessibility and push integrations*

- [x] Configure Service Worker and Cache API for offline startup
- [x] Setup Web App Manifest for installable chat application
- [x] Integrate Static asset caching and offline fallback pages
- [x] Setup background synchronization for chat updates

---

## 📞 Phase 9: Video & Voice Calls
*Real-time audio/video communication*

- [x] Setup WebRTC peer connection logic on the frontend
- [x] Implement Socket.IO signaling mechanism on the backend to exchange SDP offers/answers and ICE candidates
- [x] Create Call state overlay UI (Incoming call, Outgoing call, Active call screen)
- [x] Implement camera/microphone toggles and screen-sharing support

---

## 🟢 Phase 10: Real-time Presence Extensions
*Enhancing the presence state synchronization*

- [x] Broadcast detailed statuses:
  - [x] "Typing..."
  - [x] "Recording voice..."
  - [x] "Uploading file..."
- [x] Optimize presence heartbeats to avoid excessive database writes

---

## 🔍 Phase 11: Global Advanced Search
*Locating users, documents, and past chats globally*

- [ ] Implement global search indexing endpoint on the backend
- [ ] Add query filters (Search by file type, sender, date range, text match)
- [ ] Build search results portal on the frontend sidebar

---

## 🛡️ Phase 12: Enhanced Security & E2E Encryption
*Securing the network and message contents*

- [x] **E2EE Prototype**: Implement cryptographic message encryption/decryption using the Web Crypto API
- [x] Establish secure key exchanges between client pairs (ECDH P-256 + HKDF + AES-GCM-256)
- [x] Implement stricter backend rate limits for API authentication and socket events
- [x] Setup input sanitization for all socket payloads to prevent XSS

---

## 🚀 Phase 13: Production Scaling
*Architecting for high volume concurrent connections*

- [ ] Integrate Redis Adapter with Socket.IO backend to allow multi-instance communications
- [ ] Setup Redis client container for caching and state sharing
- [ ] Setup load balancer (e.g., NGINX) configured with sticky sessions for WebSockets
- [ ] Perform simple load testing using tools like Artillery
