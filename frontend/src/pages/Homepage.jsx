import { Link } from 'react-router-dom'
import { Lock, Video, WifiOff, ShieldCheck } from 'lucide-react'
import { useInstall } from '../context/InstallContext'
import { YappyLogo } from '../components/YappyLogo'

function HomePage() {
  const { isInstallable, install } = useInstall()

  return (
    <div className="space-y-10 py-6">
      {/* Hero Banner */}
      <div className="bg-gradient-to-br from-purple-600 via-violet-600 to-indigo-700 text-white rounded-3xl p-8 md:p-12 shadow-xl relative overflow-hidden">
        <div className="relative z-10 max-w-2xl space-y-5">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/15 text-white text-xs font-bold backdrop-blur-sm">
            <ShieldCheck className="w-4 h-4" />
            End-to-End Encrypted Real-Time Messaging & Calling
          </div>

          <div className="bg-white/95 dark:bg-gray-900/95 w-fit px-5 py-3 rounded-2xl shadow-lg">
            <YappyLogo size="md" showTagline />
          </div>

          <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight leading-tight">
            Private chats, crystal-clear WebRTC calls, offline-first PWA.
          </h1>
          <p className="text-sm md:text-base text-purple-100 leading-relaxed">
            Built with client-side ECDH (P-256) + AES-GCM (256-bit) encryption, peer-to-peer voice, video & screen sharing, real-time Socket.IO messaging, and IndexedDB offline sync.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              to="/auth"
              className="bg-white text-purple-700 hover:bg-purple-50 px-6 py-3 rounded-xl text-sm font-extrabold transition-all shadow-md"
            >
              Start Yapping
            </Link>
            {isInstallable && (
              <button
                type="button"
                onClick={install}
                className="bg-white/15 hover:bg-white/25 text-white border border-white/25 px-5 py-3 rounded-xl text-sm font-bold transition-all cursor-pointer"
              >
                Install PWA
              </button>
            )}
          </div>
        </div>

        <div className="absolute -right-16 -bottom-16 w-80 h-80 bg-white/10 rounded-full blur-3xl pointer-events-none" />
      </div>

      {/* Capabilities Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-gray-800 border border-[#f1eef7] dark:border-gray-700 rounded-2xl p-6 shadow-xs space-y-3">
          <div className="w-11 h-11 rounded-xl bg-purple-50 dark:bg-purple-950/30 text-purple-600 dark:text-purple-400 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-base font-extrabold text-gray-900 dark:text-gray-100">
            Zero-Knowledge E2EE
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
            Web Crypto API with ECDH (P-256) key exchange and AES-GCM (256-bit) ciphers. Serialized JWK keys remain in IndexedDB so plaintext never leaves your device.
          </p>
        </div>

        <div className="bg-white dark:bg-gray-800 border border-[#f1eef7] dark:border-gray-700 rounded-2xl p-6 shadow-xs space-y-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Video className="w-5 h-5" />
          </div>
          <h2 className="text-base font-extrabold text-gray-900 dark:text-gray-100">
            WebRTC Calls & Screen Share
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
            Peer-to-peer audio calls, video calls, and screen sharing over WebRTC with Socket.IO signaling, synchronized mic/camera toggles, and local call history logging.
          </p>
        </div>

        <div className="bg-white dark:bg-gray-800 border border-[#f1eef7] dark:border-gray-700 rounded-2xl p-6 shadow-xs space-y-3">
          <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <WifiOff className="w-5 h-5" />
          </div>
          <h2 className="text-base font-extrabold text-gray-900 dark:text-gray-100">
            Offline-First PWA & Push
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
            IndexedDB message queueing, Background Sync on reconnect, Better Auth 30-day sessions with local caching, and VAPID Web Push notifications.
          </p>
        </div>
      </div>
    </div>
  )
}

export default HomePage
