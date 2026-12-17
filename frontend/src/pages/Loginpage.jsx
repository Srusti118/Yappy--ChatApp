import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { authClient } from '../services/auth-client'
import { api } from '../services/api'
import { YappyLogo } from '../components/YappyLogo'

const PENDING_INVITE_KEY = 'yappy_pending_invite'

function LoginPage({ defaultSignup = true }) {
  const [searchParams] = useSearchParams()
  const modeParam = searchParams.get('mode')
  const inviteId = searchParams.get('invite') || ''
  const inviterName = searchParams.get('from') || ''

  const [isSignup, setIsSignup] = useState(() => {
    if (modeParam === 'signin') return false
    if (modeParam === 'signup') return true
    if (inviteId) return true
    return defaultSignup
  })
  const [authError, setAuthError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [providers, setProviders] = useState({ google: true, github: true })
  const { signup, login, currentUser } = useAuth()
  const navigate = useNavigate()

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm()

  useEffect(() => {
    if (inviteId) {
      try {
        sessionStorage.setItem(
          PENDING_INVITE_KEY,
          JSON.stringify({ inviterId: inviteId, inviterName })
        )
      } catch {
        // Ignore storage restrictions
      }
    }
  }, [inviteId, inviterName])

  useEffect(() => {
    if (currentUser) {
      navigate('/', { replace: true })
    }
  }, [currentUser, navigate])

  useEffect(() => {
    api
      .getAuthProviders()
      .then((res) => {
        if (res?.providers) setProviders(res.providers)
      })
      .catch(() => {})
  }, [])

  async function onSubmit(data) {
    setAuthError('')
    setSubmitting(true)
    try {
      if (isSignup) {
        await signup(data.email, data.username, data.password)
      } else {
        await login(data.email, data.password)
      }
      reset()
      navigate('/')
    } catch (err) {
      setAuthError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSocialLogin(provider) {
    setAuthError('')
    if (providers[provider] === false) {
      setAuthError(
        `${provider === 'google' ? 'Google' : 'GitHub'} OAuth client credentials are not configured in backend/.env yet.`
      )
      return
    }
    try {
      await authClient.signIn.social({
        provider,
        callbackURL: `${window.location.origin}/`,
      })
    } catch (err) {
      setAuthError(err.message || `Failed to login with ${provider}`)
    }
  }

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-3 sm:px-4 py-6 sm:py-8">
      <div className="bg-white dark:bg-gray-800 border border-[#f1eef7] dark:border-gray-700 rounded-3xl shadow-[0_12px_40px_-15px_rgba(124,58,237,0.14)] p-5 sm:p-8 w-full max-w-md space-y-5 sm:space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <YappyLogo size="lg" showTagline />
          {inviteId && (
            <div className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200/70 dark:border-purple-800 text-xs font-bold text-purple-700 dark:text-purple-300">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                {inviterName ? `${inviterName} invited you to join yappy` : 'You were invited to join yappy'}
              </span>
            </div>
          )}
          <div className="pt-1">
            <h1 className="text-xl font-extrabold text-gray-900 dark:text-gray-100">
              {isSignup ? 'Create your account' : 'Welcome back'}
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {isSignup
                ? 'Sign up so friends on yappy can find you and start chatting'
                : 'Sign in to continue yapping'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
              Email
            </label>
            <input
              {...register('email', {
                required: 'Email is required',
                pattern: {
                  value: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]/,
                  message: 'Invalid email address',
                },
              })}
              type="email"
              placeholder="you@example.com"
              className="px-4 py-2.5 bg-[#f9f8fc] dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100 rounded-xl text-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
            {errors.email && (
              <p className="text-red-500 text-xs">{errors.email.message}</p>
            )}
          </div>

          {isSignup && (
            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
                Username
              </label>
              <input
                {...register('username', {
                  required: 'Username is required',
                  minLength: { value: 2, message: 'At least 2 characters' },
                })}
                type="text"
                placeholder="Choose a display username"
                className="px-4 py-2.5 bg-[#f9f8fc] dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100 rounded-xl text-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
              {errors.username && (
                <p className="text-red-500 text-xs">{errors.username.message}</p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
              Password
            </label>
            <input
              {...register('password', {
                required: 'Password is required',
                minLength: {
                  value: 8,
                  message: 'Password must be at least 8 characters',
                },
              })}
              type="password"
              placeholder="Minimum 8 characters"
              className="px-4 py-2.5 bg-[#f9f8fc] dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100 rounded-xl text-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
            {errors.password && (
              <p className="text-red-500 text-xs">{errors.password.message}</p>
            )}
          </div>

          {authError && (
            <p className="text-red-500 text-xs font-semibold bg-red-50 dark:bg-red-950/30 p-2.5 rounded-xl">
              {authError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white py-2.5 rounded-xl text-sm font-bold shadow-md shadow-purple-600/20 transition-all cursor-pointer"
          >
            {submitting
              ? 'Please wait...'
              : isSignup
                ? 'Create Account'
                : 'Sign In'}
          </button>
        </form>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-gray-200 dark:border-gray-700" />
          </div>
          <div className="relative flex justify-center text-[11px] font-bold uppercase tracking-wider">
            <span className="bg-white dark:bg-gray-800 px-3 text-gray-400">
              Or continue with
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleSocialLogin('google')}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 rounded-xl text-sm font-semibold hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                fill="#4285F4"
              />
              <path
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                fill="#34A853"
              />
              <path
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                fill="#FBBC05"
              />
              <path
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                fill="#EA4335"
              />
            </svg>
            Google
          </button>

          <button
            type="button"
            onClick={() => handleSocialLogin('github')}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 rounded-xl text-sm font-semibold hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
              <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
            </svg>
            GitHub
          </button>
        </div>

        <p className="text-xs text-center text-gray-500 dark:text-gray-400">
          {isSignup ? 'Already have an account?' : "Don't have an account?"}
          <button
            type="button"
            onClick={() => {
              setIsSignup(!isSignup)
              setAuthError('')
              reset()
            }}
            className="text-purple-700 dark:text-purple-400 ml-1 hover:underline font-bold cursor-pointer"
          >
            {isSignup ? 'Sign in' : 'Sign up'}
          </button>
        </p>
      </div>
    </div>
  )
}

export default LoginPage
