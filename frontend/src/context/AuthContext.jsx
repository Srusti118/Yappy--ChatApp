/* eslint-disable react-refresh/only-export-components */
import { createContext, useState, useContext, useEffect, useCallback } from 'react'
import { authClient } from '../services/auth-client'
import { api, API_BASE_URL } from '../services/api'
import { ensureIdentityKeys } from '../services/cryptoService'
import { disconnectSocket } from '../services/socket'

const AuthContext = createContext(null)
const SESSION_CACHE_KEY = 'yappy_cached_user_v1'

function readCachedUser() {
  try {
    const raw = localStorage.getItem(SESSION_CACHE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeCachedUser(user) {
  try {
    if (user) {
      localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(user))
    } else {
      localStorage.removeItem(SESSION_CACHE_KEY)
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(() => readCachedUser())
  const [loading, setLoading] = useState(() => !readCachedUser())

  const sessionQuery = authClient.useSession()
  const session = sessionQuery?.data
  const isPending = sessionQuery?.isPending

  const syncUserAndKeys = useCallback(async (baseUser) => {
    if (!baseUser) return
    try {
      // Ensure local ECDH P-256 JWK keypair exists in IndexedDB and publish public JWK
      const identity = await ensureIdentityKeys(baseUser.id)
      const meRes = await api.getMe().catch(() => null)
      const serverUser = meRes?.user || baseUser

      if (
        identity?.publicKeyJwk &&
        serverUser.keyFingerprint !== identity.fingerprint
      ) {
        const updated = await api.publishPublicKey(
          identity.publicKeyJwk,
          identity.fingerprint
        )
        if (updated?.user) {
          setCurrentUser(updated.user)
          writeCachedUser(updated.user)
          return
        }
      }

      const merged = {
        ...baseUser,
        ...serverUser,
        keyFingerprint: identity?.fingerprint || serverUser.keyFingerprint || '',
        publicKeyJwk: identity?.publicKeyJwk || serverUser.publicKeyJwk || null,
      }
      setCurrentUser(merged)
      writeCachedUser(merged)
    } catch {
      // Offline reload: keep cached user session cleanly
      setCurrentUser((prev) => prev || baseUser)
    }
  }, [])

  useEffect(() => {
    if (isPending) return
    let active = true

    async function reconcileSession() {
      if (session?.user) {
        const normalized = {
          id: session.user.id,
          email: session.user.email,
          username:
            session.user.username ||
            session.user.name ||
            session.user.email?.split('@')[0] ||
            'User',
          name: session.user.name || session.user.username || '',
          avatar: session.user.image || '',
        }
        await Promise.resolve()
        if (!active) return
        setCurrentUser((prev) => ({ ...(prev || {}), ...normalized }))
        writeCachedUser(normalized)
        setLoading(false)
        await syncUserAndKeys(normalized)
      } else if (navigator.onLine) {
        await Promise.resolve()
        if (!active) return
        setCurrentUser(null)
        writeCachedUser(null)
        setLoading(false)
      } else {
        await Promise.resolve()
        if (!active) return
        setLoading(false)
      }
    }

    reconcileSession()
    return () => {
      active = false
    }
  }, [session, isPending, syncUserAndKeys])

  async function signup(email, username, password) {
    const { data, error } = await authClient.signUp.email({
      email,
      password,
      username,
      name: username,
    })

    if (error) {
      throw new Error(error.message || 'Failed to sign up')
    }

    if (data?.user) {
      const userObj = {
        id: data.user.id,
        email: data.user.email,
        username: data.user.username || data.user.name || '',
        name: data.user.name || '',
        avatar: data.user.image || '',
      }
      setCurrentUser(userObj)
      writeCachedUser(userObj)
      await syncUserAndKeys(userObj)
    }
  }

  async function login(email, password) {
    const { data, error } = await authClient.signIn.email({
      email,
      password,
    })

    if (error) {
      throw new Error(error.message || 'Failed to log in')
    }

    if (data?.user) {
      const userObj = {
        id: data.user.id,
        email: data.user.email,
        username: data.user.username || data.user.name || '',
        name: data.user.name || '',
        avatar: data.user.image || '',
      }
      setCurrentUser(userObj)
      writeCachedUser(userObj)
      await syncUserAndKeys(userObj)
    }
  }

  async function updateProfile(updates) {
    const res = await api.updateMe(updates)
    if (res?.user) {
      setCurrentUser(res.user)
      writeCachedUser(res.user)
    }
    return res.user
  }

  async function logout() {
    disconnectSocket()
    const { error } = await authClient.signOut()
    if (error) {
      console.error('Failed to sign out on Better Auth:', error)
    }
    setCurrentUser(null)
    writeCachedUser(null)
  }

  async function deleteAccount(password) {
    const res = await fetch(`${API_BASE_URL}/api/auth/deleteaccount`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
      credentials: 'include',
    })

    const data = await res.json()
    if (!res.ok) throw new Error(data.error)

    disconnectSocket()
    await authClient.signOut()
    setCurrentUser(null)
    writeCachedUser(null)
    return data
  }

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        loading,
        signup,
        login,
        logout,
        updateProfile,
        deleteAccount,
      }}
    >
      {loading ? (
        <div className="min-h-screen flex flex-col items-center justify-center bg-[#fdfcff] dark:bg-gray-900 gap-3">
          <div className="w-11 h-11 border-4 border-purple-200 dark:border-purple-900 border-t-purple-600 dark:border-t-purple-400 rounded-full animate-spin"></div>
          <p className="text-xs font-semibold text-purple-600 dark:text-purple-400 tracking-wide">
            Unlocking yappy...
          </p>
        </div>
      ) : (
        children
      )}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}

export default AuthContext
