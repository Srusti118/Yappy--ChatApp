import { create } from 'zustand'
import { getSocket } from '../services/socket'
import { getCallHistory, saveCallHistoryEntry, clearCallHistory } from '../utils/db'

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
}

let peerConnection = null
let pendingCandidates = []

function cleanupPeerConnection() {
  if (peerConnection) {
    peerConnection.onicecandidate = null
    peerConnection.ontrack = null
    peerConnection.onconnectionstatechange = null
    peerConnection.close()
    peerConnection = null
  }
  pendingCandidates = []
}

function stopMediaStream(stream) {
  if (!stream) return
  stream.getTracks().forEach((track) => track.stop())
}

export const useCallStore = create((set, get) => ({
  status: 'idle', // 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active'
  callId: null,
  conversationId: null,
  callType: 'audio',
  direction: 'outgoing',
  peer: null,
  localStream: null,
  remoteStream: null,
  screenStream: null,
  isMuted: false,
  isCameraOff: false,
  isScreenSharing: false,
  remoteMediaState: {
    isMuted: false,
    isCameraOff: false,
    isScreenSharing: false,
  },
  startedAt: null,
  connectedAt: null,
  hadScreenShare: false,
  error: null,
  callHistory: [],

  loadCallHistory: async () => {
    const entries = await getCallHistory().catch(() => [])
    set({ callHistory: entries })
  },

  clearAllCallHistory: async () => {
    await clearCallHistory().catch(() => {})
    set({ callHistory: [] })
  },

  clearError: () => set({ error: null }),

  _createPeerConnection: (targetUserId, callId) => {
    cleanupPeerConnection()
    const pc = new RTCPeerConnection(ICE_SERVERS)
    const remoteStream = new MediaStream()
    set({ remoteStream })

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        const socket = getSocket()
        socket?.emit('call:ice-candidate', {
          callId,
          targetUserId,
          candidate: event.candidate,
        })
      }
    }

    pc.ontrack = (event) => {
      event.streams?.[0]?.getTracks().forEach((track) => {
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track)
        }
      })
      if (!event.streams?.length && event.track) {
        remoteStream.addTrack(event.track)
      }
      set({ remoteStream: new MediaStream(remoteStream.getTracks()) })
    }

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        set((state) => ({
          status: 'active',
          connectedAt: state.connectedAt || Date.now(),
        }))
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (get().status !== 'idle') {
          get().endCall('completed')
        }
      }
    }

    peerConnection = pc
    return pc
  },

  startCall: async ({ conversationId, peer, callType = 'audio', currentUser }) => {
    if (get().status !== 'idle' || !peer?.id || !currentUser) return

    const socket = getSocket()
    if (!socket?.connected) {
      set({ error: 'Cannot start a call while offline.' })
      return
    }

    const callId =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `call-${Date.now()}`

    try {
      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video',
      })

      set({
        status: 'outgoing',
        callId,
        conversationId,
        callType,
        direction: 'outgoing',
        peer,
        localStream,
        remoteStream: null,
        screenStream: null,
        isMuted: false,
        isCameraOff: callType !== 'video',
        isScreenSharing: false,
        remoteMediaState: {
          isMuted: false,
          isCameraOff: callType !== 'video',
          isScreenSharing: false,
        },
        startedAt: Date.now(),
        connectedAt: null,
        hadScreenShare: false,
        error: null,
      })

      const pc = get()._createPeerConnection(peer.id, callId)
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream))

      socket.emit(
        'call:initiate',
        {
          callId,
          conversationId,
          targetUserId: peer.id,
          callType,
          caller: {
            id: currentUser.id,
            username: currentUser.username,
            avatar: currentUser.avatar || '',
          },
        },
        (ack) => {
          if (!ack?.ok) {
            set({ error: ack?.error || 'User is unavailable' })
            get().endCall('missed', false)
          }
        }
      )
    } catch (err) {
      set({
        error:
          err?.name === 'NotAllowedError'
            ? 'Microphone/camera permission denied. Allow access to make calls.'
            : 'Unable to access microphone or camera.',
      })
    }
  },

  acceptIncomingCall: async () => {
    const { callId, conversationId, callType, peer } = get()
    if (!callId || !peer?.id) return

    const socket = getSocket()
    try {
      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video',
      })

      set({
        status: 'connecting',
        localStream,
        isMuted: false,
        isCameraOff: callType !== 'video',
        isScreenSharing: false,
        error: null,
      })

      const pc = get()._createPeerConnection(peer.id, callId)
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream))

      socket?.emit('call:accept', {
        callId,
        conversationId,
        targetUserId: peer.id,
      })
    } catch {
      set({ error: 'Could not access microphone/camera to answer call.' })
      get().rejectIncomingCall('media_error')
    }
  },

  rejectIncomingCall: async (reason = 'declined') => {
    const { callId, peer, conversationId, callType, startedAt } = get()
    const socket = getSocket()
    if (peer?.id && callId) {
      socket?.emit('call:reject', { callId, targetUserId: peer.id, reason })
      await saveCallHistoryEntry({
        callId,
        conversationId,
        peerId: peer.id,
        peerName: peer.username || 'User',
        peerAvatar: peer.avatar || '',
        callType,
        direction: 'incoming',
        status: 'rejected',
        startedAt: new Date(startedAt || Date.now()).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: 0,
        hadScreenShare: false,
      }).catch(() => {})
      get().loadCallHistory()
    }
    stopMediaStream(get().localStream)
    stopMediaStream(get().screenStream)
    cleanupPeerConnection()
    set({
      status: 'idle',
      callId: null,
      localStream: null,
      remoteStream: null,
      screenStream: null,
      peer: null,
    })
  },

  toggleMute: () => {
    const { localStream, isMuted, isCameraOff, isScreenSharing, callId, peer } = get()
    const nextMuted = !isMuted
    if (localStream) {
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted
      })
    }
    set({ isMuted: nextMuted })

    if (peer?.id && callId) {
      getSocket()?.emit('call:media-state', {
        callId,
        targetUserId: peer.id,
        isMuted: nextMuted,
        isCameraOff,
        isScreenSharing,
      })
    }
  },

  toggleCamera: async () => {
    const { localStream, isMuted, isCameraOff, isScreenSharing, callId, peer } = get()
    const nextCameraOff = !isCameraOff

    if (localStream) {
      const videoTracks = localStream.getVideoTracks()
      if (videoTracks.length > 0) {
        videoTracks.forEach((track) => {
          track.enabled = !nextCameraOff
        })
      } else if (!nextCameraOff) {
        try {
          const camStream = await navigator.mediaDevices.getUserMedia({ video: true })
          const camTrack = camStream.getVideoTracks()[0]
          if (camTrack) {
            localStream.addTrack(camTrack)
            if (peerConnection) {
              const videoSender = peerConnection
                .getSenders()
                .find((s) => s.track?.kind === 'video')
              if (videoSender) {
                await videoSender.replaceTrack(camTrack)
              } else {
                peerConnection.addTrack(camTrack, localStream)
                // Renegotiate when upgrading an audio-only call to video
                if (peer?.id && callId) {
                  const offer = await peerConnection.createOffer()
                  await peerConnection.setLocalDescription(offer)
                  getSocket()?.emit('call:offer', { callId, targetUserId: peer.id, offer })
                }
              }
            }
          }
        } catch {
          set({ error: 'Camera permission unavailable.' })
          return
        }
      }
    }

    set({ isCameraOff: nextCameraOff })
    if (peer?.id && callId) {
      getSocket()?.emit('call:media-state', {
        callId,
        targetUserId: peer.id,
        isMuted,
        isCameraOff: nextCameraOff,
        isScreenSharing,
      })
    }
  },

  toggleScreenShare: async () => {
    const {
      isScreenSharing,
      screenStream,
      localStream,
      isMuted,
      isCameraOff,
      callId,
      peer,
    } = get()

    if (isScreenSharing) {
      stopMediaStream(screenStream)
      const camTrack = localStream?.getVideoTracks()?.[0] || null
      if (peerConnection) {
        const videoSender = peerConnection.getSenders().find((s) => s.track?.kind === 'video')
        if (videoSender) {
          await videoSender.replaceTrack(camTrack)
        }
      }
      set({ isScreenSharing: false, screenStream: null })
      if (peer?.id && callId) {
        getSocket()?.emit('call:media-state', {
          callId,
          targetUserId: peer.id,
          isMuted,
          isCameraOff,
          isScreenSharing: false,
        })
      }
      return
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      })
      const screenTrack = displayStream.getVideoTracks()[0]
      if (!screenTrack) return

      screenTrack.onended = () => {
        if (get().isScreenSharing) {
          get().toggleScreenShare()
        }
      }

      if (peerConnection) {
        const videoSender = peerConnection.getSenders().find((s) => s.track?.kind === 'video')
        if (videoSender) {
          await videoSender.replaceTrack(screenTrack)
        } else {
          peerConnection.addTrack(screenTrack, displayStream)
          if (peer?.id && callId) {
            const offer = await peerConnection.createOffer()
            await peerConnection.setLocalDescription(offer)
            getSocket()?.emit('call:offer', { callId, targetUserId: peer.id, offer })
          }
        }
      }

      set({
        isScreenSharing: true,
        screenStream: displayStream,
        hadScreenShare: true,
      })

      if (peer?.id && callId) {
        getSocket()?.emit('call:media-state', {
          callId,
          targetUserId: peer.id,
          isMuted,
          isCameraOff,
          isScreenSharing: true,
        })
      }
    } catch {
      // User cancelled screen share picker
    }
  },

  endCall: async (finalStatus = null, emitSignal = true) => {
    const {
      callId,
      conversationId,
      peer,
      callType,
      direction,
      startedAt,
      connectedAt,
      hadScreenShare,
      localStream,
      screenStream,
      status,
    } = get()

    if (status === 'idle') return

    const now = Date.now()
    const durationSeconds = connectedAt ? Math.max(1, Math.round((now - connectedAt) / 1000)) : 0
    const resolvedStatus =
      finalStatus || (connectedAt ? 'completed' : direction === 'outgoing' ? 'cancelled' : 'missed')

    if (emitSignal && peer?.id && callId) {
      getSocket()?.emit('call:end', {
        callId,
        targetUserId: peer.id,
        durationSeconds,
      })
    }

    if (callId && peer?.id) {
      await saveCallHistoryEntry({
        callId,
        conversationId,
        peerId: peer.id,
        peerName: peer.username || 'User',
        peerAvatar: peer.avatar || '',
        callType,
        direction,
        status: resolvedStatus,
        startedAt: new Date(startedAt || now).toISOString(),
        endedAt: new Date(now).toISOString(),
        durationSeconds,
        hadScreenShare,
      }).catch(() => {})
      get().loadCallHistory()
    }

    stopMediaStream(localStream)
    stopMediaStream(screenStream)
    cleanupPeerConnection()

    set({
      status: 'idle',
      callId: null,
      conversationId: null,
      peer: null,
      localStream: null,
      remoteStream: null,
      screenStream: null,
      isMuted: false,
      isCameraOff: false,
      isScreenSharing: false,
      startedAt: null,
      connectedAt: null,
      hadScreenShare: false,
    })
  },

  bindCallSocketListeners: (socket) => {
    if (!socket) return () => {}

    const onIncomingCall = ({ callId, conversationId, callType, caller }) => {
      if (get().status !== 'idle') {
        socket.emit('call:reject', {
          callId,
          targetUserId: caller.id,
          reason: 'busy',
        })
        return
      }

      set({
        status: 'incoming',
        callId,
        conversationId,
        callType: callType || 'audio',
        direction: 'incoming',
        peer: caller,
        startedAt: Date.now(),
        connectedAt: null,
        hadScreenShare: false,
        error: null,
      })
    }

    const onCallAccepted = async ({ callId }) => {
      if (get().callId !== callId || !peerConnection) return
      set({ status: 'connecting' })
      try {
        const offer = await peerConnection.createOffer()
        await peerConnection.setLocalDescription(offer)
        socket.emit('call:offer', {
          callId,
          targetUserId: get().peer.id,
          offer,
        })
      } catch {
        get().endCall('completed')
      }
    }

    const onCallRejected = ({ callId, reason }) => {
      if (get().callId !== callId) return
      set({
        error: reason === 'busy' ? 'User is on another call.' : 'Call was declined.',
      })
      get().endCall('rejected', false)
    }

    const onCallEnded = ({ callId }) => {
      if (get().callId !== callId) return
      get().endCall(null, false)
    }

    const onOffer = async ({ callId, fromUserId, offer }) => {
      if (get().callId !== callId || !peerConnection) return
      try {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(offer))
        while (pendingCandidates.length > 0) {
          const c = pendingCandidates.shift()
          await peerConnection.addIceCandidate(new RTCIceCandidate(c)).catch(() => {})
        }
        const answer = await peerConnection.createAnswer()
        await peerConnection.setLocalDescription(answer)
        socket.emit('call:answer', {
          callId,
          targetUserId: fromUserId,
          answer,
        })
        set((state) => ({
          status: 'active',
          connectedAt: state.connectedAt || Date.now(),
        }))
      } catch {
        get().endCall('completed')
      }
    }

    const onAnswer = async ({ callId, answer }) => {
      if (get().callId !== callId || !peerConnection) return
      try {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(answer))
        while (pendingCandidates.length > 0) {
          const c = pendingCandidates.shift()
          await peerConnection.addIceCandidate(new RTCIceCandidate(c)).catch(() => {})
        }
        set((state) => ({
          status: 'active',
          connectedAt: state.connectedAt || Date.now(),
        }))
      } catch {
        get().endCall('completed')
      }
    }

    const onIceCandidate = async ({ callId, candidate }) => {
      if (get().callId !== callId || !peerConnection || !candidate) return
      if (peerConnection.remoteDescription) {
        await peerConnection.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {})
      } else {
        pendingCandidates.push(candidate)
      }
    }

    const onMediaState = ({ callId, isMuted, isCameraOff, isScreenSharing }) => {
      if (get().callId !== callId) return
      set({
        remoteMediaState: { isMuted, isCameraOff, isScreenSharing },
      })
    }

    socket.on('call:incoming', onIncomingCall)
    socket.on('call:accepted', onCallAccepted)
    socket.on('call:rejected', onCallRejected)
    socket.on('call:ended', onCallEnded)
    socket.on('call:offer', onOffer)
    socket.on('call:answer', onAnswer)
    socket.on('call:ice-candidate', onIceCandidate)
    socket.on('call:media-state', onMediaState)

    return () => {
      socket.off('call:incoming', onIncomingCall)
      socket.off('call:accepted', onCallAccepted)
      socket.off('call:rejected', onCallRejected)
      socket.off('call:ended', onCallEnded)
      socket.off('call:offer', onOffer)
      socket.off('call:answer', onAnswer)
      socket.off('call:ice-candidate', onIceCandidate)
      socket.off('call:media-state', onMediaState)
    }
  },
}))
