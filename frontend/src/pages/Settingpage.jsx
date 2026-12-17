import { useContext, useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Camera, KeyRound, ShieldCheck, LogOut } from 'lucide-react'
import ThemeContext from '../context/ThemeContext'
import { useAuth } from '../context/AuthContext'
import { useInstall } from '../context/InstallContext'
import { api } from '../services/api'
import { ensureIdentityKeys } from '../services/cryptoService'
import { Avatar } from '../components/Avatar'
import {
  subscribeUserToPush,
  unsubscribeUserFromPush,
  getSubscriptionState,
  triggerTestPush,
} from '../services/pushService'

function SettingsPage() {
  const { theme, setTheme } = useContext(ThemeContext)
  const { currentUser, updateProfile, logout, deleteAccount } = useAuth()
  const { isInstallable, isInstalled, install } = useInstall()
  const navigate = useNavigate()

  const [activeTab, setActiveTab] = useState('profile')
  const [username, setUsername] = useState(currentUser?.username || '')
  const [bio, setBio] = useState(currentUser?.bio || '')
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileMsg, setProfileMsg] = useState('')
  const [profileErr, setProfileErr] = useState('')
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [identityInfo, setIdentityInfo] = useState(null)
  const fileInputRef = useRef(null)

  const [password, setPassword] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)

  const [permission, setPermission] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  )
  const [isSubscribed, setIsSubscribed] = useState(false)
  const [pushLoading, setPushLoading] = useState(false)
  const [pushError, setPushError] = useState('')
  const [pushSuccess, setPushSuccess] = useState('')

  useEffect(() => {
    if (currentUser?.id) {
      ensureIdentityKeys(currentUser.id).then(setIdentityInfo).catch(() => {})
    }
  }, [currentUser?.id])

  useEffect(() => {
    getSubscriptionState().then(setIsSubscribed).catch(() => {})
  }, [])

  async function handleSaveProfile(e) {
    e.preventDefault()
    setProfileMsg('')
    setProfileErr('')
    setProfileSaving(true)
    try {
      await updateProfile({ username: username.trim(), bio: bio.trim() })
      setProfileMsg('Profile updated successfully!')
    } catch (err) {
      setProfileErr(err.message || 'Failed to update profile')
    } finally {
      setProfileSaving(false)
    }
  }

  async function handleAvatarUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setAvatarUploading(true)
    setProfileErr('')
    setProfileMsg('')
    try {
      const uploaded = await api.uploadFile(file)
      await updateProfile({ avatar: uploaded.url })
      setProfileMsg('Profile photo updated!')
    } catch (err) {
      setProfileErr(err.message || 'Failed to upload photo')
    } finally {
      setAvatarUploading(false)
      e.target.value = ''
    }
  }

  async function handleToggleNotifications() {
    setPushError('')
    setPushSuccess('')
    setPushLoading(true)
    try {
      if (permission === 'denied') {
        throw new Error('Notifications are blocked by your browser settings.')
      }
      let currentPermission = permission
      if (currentPermission === 'default') {
        const result = await Notification.requestPermission()
        setPermission(result)
        currentPermission = result
      }
      if (currentPermission === 'granted') {
        if (isSubscribed) {
          await unsubscribeUserFromPush()
          setIsSubscribed(false)
          setPushSuccess('Unsubscribed from push notifications.')
        } else {
          await subscribeUserToPush()
          setIsSubscribed(true)
          setPushSuccess('Subscribed to push notifications!')
        }
      } else {
        throw new Error('Permission to show notifications was denied.')
      }
    } catch (err) {
      setPushError(err.message || 'Failed to update notification settings.')
    } finally {
      setPushLoading(false)
    }
  }

  async function handleSendTestPush() {
    setPushError('')
    setPushSuccess('')
    setPushLoading(true)
    try {
      const result = await triggerTestPush()
      setPushSuccess(result.message || 'Test push dispatched!')
    } catch (err) {
      setPushError(err.message || 'Failed to trigger test push.')
    } finally {
      setPushLoading(false)
    }
  }

  async function handleDeleteAccount(e) {
    e.preventDefault()
    setDeleteError('')
    setIsDeleting(true)
    try {
      await deleteAccount(password)
      navigate('/auth')
    } catch (err) {
      setDeleteError(err.message)
    } finally {
      setIsDeleting(false)
    }
  }

  const tabs = [
    { id: 'profile', label: 'Profile' },
    { id: 'security', label: 'E2EE Keys' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'general', label: 'Appearance & PWA' },
    { id: 'account', label: 'Account' },
  ]

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-6 py-8 space-y-6">
      <div className="border-b border-[#f3f0f7] dark:border-gray-800 pb-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="p-2.5 rounded-xl border border-[#ece7f6] dark:border-gray-700 text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-gray-800 transition-colors"
            title="Back to Chats"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-gray-900 dark:text-gray-100 tracking-tight">
              Settings
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Manage your profile, encryption keys, notifications, and app preferences
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={async () => {
            await logout()
            navigate('/auth')
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/20 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
        {/* Tabs */}
        <div className="md:col-span-1 flex md:flex-col gap-1.5 overflow-x-auto pb-2 md:pb-0">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-xl text-sm font-bold text-left whitespace-nowrap transition-all cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/30 dark:text-purple-400'
                  : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Panels */}
        <div className="md:col-span-3 space-y-6">
          {activeTab === 'profile' && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-white dark:bg-gray-800 border border-[#f3f0f7] dark:border-gray-700 rounded-2xl p-6 space-y-5"
            >
              <div className="flex items-center gap-5">
                <div className="relative">
                  <Avatar
                    src={currentUser?.avatar}
                    name={currentUser?.username}
                    size="xl"
                    isOnline
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={avatarUploading}
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-purple-600 hover:bg-purple-700 text-white flex items-center justify-center shadow-md cursor-pointer"
                    title="Upload profile picture"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleAvatarUpload}
                  />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-gray-900 dark:text-white">
                    {currentUser?.username}
                  </h2>
                  <p className="text-xs text-gray-400">{currentUser?.email}</p>
                  {avatarUploading && (
                    <p className="text-xs text-purple-600 font-semibold mt-1">
                      Uploading photo...
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-3 max-w-md">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-bold text-gray-600 dark:text-gray-300">
                    Username
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-bold text-gray-600 dark:text-gray-300">
                    Bio / Status
                  </label>
                  <input
                    type="text"
                    value={bio}
                    maxLength={160}
                    onChange={(e) => setBio(e.target.value)}
                    className="px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-sm"
                  />
                </div>
              </div>

              {profileErr && <p className="text-xs font-bold text-red-500">{profileErr}</p>}
              {profileMsg && <p className="text-xs font-bold text-emerald-600">{profileMsg}</p>}

              <button
                type="submit"
                disabled={profileSaving}
                className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
              >
                {profileSaving ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          )}

          {activeTab === 'security' && (
            <div className="bg-white dark:bg-gray-800 border border-[#f3f0f7] dark:border-gray-700 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-purple-600 dark:text-purple-400">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="text-lg font-extrabold text-gray-900 dark:text-white">
                  End-to-End Encryption Keys
                </h2>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                Yappy generates an <strong>ECDH (P-256)</strong> keypair inside your browser using the Web Crypto API and stores your private & derived <strong>AES-GCM (256-bit)</strong> keys as serialized JWK records in IndexedDB. Plaintext never leaves your device.
              </p>

              <div className="p-4 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/40 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-purple-700 dark:text-purple-300">
                  <KeyRound className="w-4 h-4" />
                  Device Key Fingerprint
                </div>
                <p className="font-mono text-sm font-extrabold text-gray-900 dark:text-white tracking-wider">
                  {identityInfo?.fingerprint || currentUser?.keyFingerprint || 'Generating...'}
                </p>
                <p className="text-[11px] text-gray-500">
                  Storage: IndexedDB (`yappy-offline-db / keys`) • Session: Better Auth 30-day persistent cookie + local cache
                </p>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="bg-white dark:bg-gray-800 border border-[#f3f0f7] dark:border-gray-700 rounded-2xl p-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-gray-800 dark:text-gray-100">
                  Push Notifications
                </h2>
                <p className="text-sm text-gray-400 dark:text-gray-500">
                  Receive instant VAPID Web Push alerts when offline without leaking message plaintext.
                </p>
              </div>

              {permission === 'denied' ? (
                <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 text-xs text-red-600 dark:text-red-400 font-semibold">
                  Notifications are blocked in browser settings. Allow notifications from the address bar to enable Web Push.
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-purple-50/40 dark:bg-purple-950/10 border border-purple-100 dark:border-purple-900/30 rounded-2xl p-4.5">
                  <div>
                    <p className="text-sm font-bold text-purple-800 dark:text-purple-300">
                      {permission === 'granted' && isSubscribed
                        ? 'Notifications Enabled'
                        : 'Enable Push Notifications'}
                    </p>
                    <p className="text-xs text-purple-600/80 dark:text-purple-400/80">
                      {permission === 'granted' && isSubscribed
                        ? 'Your device is subscribed for offline message alerts.'
                        : 'Subscribe to receive Web Push alerts.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {permission === 'granted' && isSubscribed && (
                      <button
                        type="button"
                        onClick={handleSendTestPush}
                        disabled={pushLoading}
                        className="px-4 py-2 rounded-xl border border-purple-200 dark:border-gray-600 text-purple-700 dark:text-purple-300 text-xs font-bold cursor-pointer"
                      >
                        Send Test Push
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleToggleNotifications}
                      disabled={pushLoading}
                      className="bg-purple-600 hover:bg-purple-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {pushLoading
                        ? 'Processing...'
                        : permission === 'granted' && isSubscribed
                          ? 'Disable'
                          : 'Enable'}
                    </button>
                  </div>
                </div>
              )}

              {pushError && <p className="text-red-500 text-xs font-bold">{pushError}</p>}
              {pushSuccess && <p className="text-emerald-600 text-xs font-bold">{pushSuccess}</p>}
            </div>
          )}

          {activeTab === 'general' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-gray-800 border border-[#f3f0f7] dark:border-gray-700 rounded-2xl p-6 space-y-4">
                <h2 className="text-lg font-bold">Appearance</h2>
                <div className="flex bg-gray-100 dark:bg-gray-900 p-1 rounded-2xl w-fit">
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                      theme === 'light'
                        ? 'bg-white dark:bg-gray-800 text-purple-600 shadow-xs'
                        : 'text-gray-500'
                    }`}
                  >
                    Light
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                      theme === 'dark'
                        ? 'bg-white dark:bg-gray-800 text-purple-600 shadow-xs'
                        : 'text-gray-500'
                    }`}
                  >
                    Dark
                  </button>
                </div>
              </div>

              <div className="bg-white dark:bg-gray-800 border border-[#f3f0f7] dark:border-gray-700 rounded-2xl p-6 space-y-3">
                <h2 className="text-lg font-bold">PWA Installation</h2>
                {isInstalled ? (
                  <p className="text-xs font-bold text-emerald-600">
                    Installed and running in standalone mode with offline caching.
                  </p>
                ) : isInstallable ? (
                  <button
                    type="button"
                    onClick={install}
                    className="px-5 py-2.5 rounded-xl bg-purple-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Install Yappy App
                  </button>
                ) : (
                  <p className="text-xs text-gray-500">
                    Open in Chrome or Edge (or Safari Share → Add to Home Screen on iOS) to install Yappy.
                  </p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'account' && (
            <form
              onSubmit={handleDeleteAccount}
              className="bg-white dark:bg-gray-800 border border-red-100 dark:border-red-950 rounded-2xl p-6 space-y-4"
            >
              <div>
                <h2 className="text-lg font-bold text-red-600 dark:text-red-400">
                  Delete Account
                </h2>
                <p className="text-xs text-gray-400 mt-1">
                  Permanently remove your account from Yappy. This cannot be undone.
                </p>
              </div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Confirm your password"
                className="w-full max-w-sm px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-sm"
              />
              {deleteError && <p className="text-xs font-bold text-red-500">{deleteError}</p>}
              <div>
                <button
                  type="submit"
                  disabled={isDeleting}
                  className="px-5 py-2.5 rounded-xl border border-red-200 dark:border-red-900 text-red-600 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/20 cursor-pointer"
                >
                  {isDeleting ? 'Deleting...' : 'Delete Account'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}

export default SettingsPage
