import { useEffect, useRef, useState } from 'react'
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  MonitorOff,
  PhoneOff,
  Phone,
  ShieldCheck,
} from 'lucide-react'
import { useCallStore } from '../store/useCallStore'
import { Avatar } from './Avatar'

function formatDuration(sec) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function CallOverlay() {
  const {
    status,
    callType,
    peer,
    localStream,
    remoteStream,
    screenStream,
    isMuted,
    isCameraOff,
    isScreenSharing,
    remoteMediaState,
    connectedAt,
    error,
    clearError,
    acceptIncomingCall,
    rejectIncomingCall,
    toggleMute,
    toggleCamera,
    toggleScreenShare,
    endCall,
  } = useCallStore()

  const localVideoRef = useRef(null)
  const remoteVideoRef = useRef(null)
  const remoteAudioRef = useRef(null)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = screenStream || localStream || null
    }
  }, [localStream, screenStream])

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream || null
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream || null
    }
  }, [remoteStream])

  useEffect(() => {
    if (status !== 'active' || !connectedAt) {
      return
    }
    const timer = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - connectedAt) / 1000)))
    }, 1000)
    return () => clearInterval(timer)
  }, [status, connectedAt])

  const displayElapsed = status === 'active' && connectedAt ? elapsed : 0

  if (status === 'idle' && !error) return null

  if (status === 'idle' && error) {
    return (
      <div className="fixed bottom-5 right-5 z-50 bg-white dark:bg-gray-800 border border-red-200 dark:border-red-900 rounded-2xl shadow-xl p-4 flex items-center gap-3 max-w-sm">
        <p className="text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>
        <button
          type="button"
          onClick={clearError}
          className="text-xs font-bold text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
        >
          Dismiss
        </button>
      </div>
    )
  }

  if (status === 'incoming') {
    return (
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-white dark:bg-gray-900 border border-purple-100 dark:border-gray-800 rounded-3xl p-8 w-full max-w-sm text-center shadow-2xl space-y-6">
          <div className="relative inline-flex">
            <span className="absolute inset-0 rounded-full bg-purple-400/30 animate-ping" />
            <Avatar src={peer?.avatar} name={peer?.username} size="xl" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-purple-600 dark:text-purple-400">
              Incoming {callType === 'video' ? 'Video' : 'Voice'} Call
            </p>
            <h3 className="text-2xl font-extrabold text-gray-900 dark:text-white mt-1">
              {peer?.username || 'Yappy User'}
            </h3>
            <p className="text-xs text-gray-400 mt-1 flex items-center justify-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              Peer-to-peer WebRTC encrypted media
            </p>
          </div>
          <div className="flex items-center justify-center gap-6 pt-2">
            <button
              type="button"
              onClick={() => rejectIncomingCall('declined')}
              className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
              title="Decline"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={acceptIncomingCall}
              className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
              title="Accept"
            >
              <Phone className="w-6 h-6" />
            </button>
          </div>
        </div>
      </div>
    )
  }

  const hasRemoteVideo =
    remoteStream &&
    remoteStream.getVideoTracks().some((t) => t.readyState === 'live') &&
    (!remoteMediaState.isCameraOff || remoteMediaState.isScreenSharing)

  return (
    <div className="fixed inset-0 z-50 bg-[#0d0728] text-white flex flex-col">
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Top Status Bar */}
      <div className="flex items-center justify-between px-6 py-4 bg-black/30 backdrop-blur-md z-10">
        <div className="flex items-center gap-3">
          <Avatar src={peer?.avatar} name={peer?.username} size="sm" />
          <div>
            <h3 className="font-bold text-sm">{peer?.username}</h3>
            <p className="text-xs text-purple-300">
              {status === 'outgoing'
                ? 'Ringing...'
                : status === 'connecting'
                  ? 'Connecting WebRTC...'
                  : formatDuration(displayElapsed)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {remoteMediaState.isMuted && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500/20 border border-red-400/30 text-red-200 text-xs font-semibold">
              <MicOff className="w-3.5 h-3.5" /> Muted
            </span>
          )}
          {remoteMediaState.isScreenSharing && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-purple-500/30 border border-purple-400/40 text-purple-100 text-xs font-semibold">
              <MonitorUp className="w-3.5 h-3.5" /> Sharing Screen
            </span>
          )}
        </div>
      </div>

      {/* Main Media Stage */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden p-4">
        {hasRemoteVideo ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-contain rounded-2xl bg-black"
          />
        ) : (
          <div className="flex flex-col items-center gap-4 text-center">
            <Avatar src={peer?.avatar} name={peer?.username} size="xl" />
            <div>
              <p className="text-xl font-bold">{peer?.username}</p>
              <p className="text-sm text-purple-300 mt-1">
                {status === 'active'
                  ? remoteMediaState.isCameraOff
                    ? 'Camera is off'
                    : 'Voice call active'
                  : 'Establishing peer connection...'}
              </p>
            </div>
          </div>
        )}

        {/* Local Self-View PiP */}
        {(localStream || screenStream) && (!isCameraOff || isScreenSharing) && (
          <div className="absolute bottom-6 right-6 w-36 sm:w-48 aspect-video rounded-2xl overflow-hidden border-2 border-purple-400/50 shadow-2xl bg-black">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
            />
          </div>
        )}
      </div>

      {/* Synchronized Call Controls */}
      <div className="py-6 px-4 bg-black/40 backdrop-blur-md flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={toggleMute}
          className={`w-13 h-13 rounded-full flex items-center justify-center transition-all cursor-pointer ${
            isMuted
              ? 'bg-red-500/90 text-white'
              : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
          title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
        >
          {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={toggleCamera}
          className={`w-13 h-13 rounded-full flex items-center justify-center transition-all cursor-pointer ${
            isCameraOff
              ? 'bg-red-500/90 text-white'
              : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
          title={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
        >
          {isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={toggleScreenShare}
          className={`w-13 h-13 rounded-full flex items-center justify-center transition-all cursor-pointer ${
            isScreenSharing
              ? 'bg-purple-600 text-white ring-2 ring-purple-300'
              : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
          title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
        >
          {isScreenSharing ? <MonitorOff className="w-5 h-5" /> : <MonitorUp className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={() => endCall('completed')}
          className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
          title="End call"
        >
          <PhoneOff className="w-6 h-6" />
        </button>
      </div>
    </div>
  )
}
