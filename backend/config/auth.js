import mongoose from 'mongoose'
import { betterAuth } from 'better-auth'
import { mongodbAdapter } from 'better-auth/adapters/mongodb'
import { username } from 'better-auth/plugins'
import { getAllowedOrigins } from './origins.js'

const client = mongoose.connection.getClient()
const db = client.db()

const isProd = process.env.NODE_ENV === 'production'
const useSecureCookies = process.env.COOKIE_SECURE === 'true' || isProd

const socialProviders = {}

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  socialProviders.google = {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  }
}

if (process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) {
  socialProviders.github = {
    clientId: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
  }
}

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:3000',
  database: mongodbAdapter(db, {
    client,
    transaction: process.env.MONGODB_TRANSACTIONS === 'true',
  }),
  account: {
    storeStateStrategy: 'database',
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30-day persistent sessions
    updateAge: 60 * 60 * 24, // Refresh session expiry every 24h on activity
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5,
    },
  },
  advanced: {
    useSecureCookies,
    defaultCookieAttributes: useSecureCookies
      ? {
          sameSite: process.env.COOKIE_SAME_SITE || 'none',
          secure: true,
          // Partitioned cookies (CHIPS) ensure auth works inside embedded WebViews
          partitioned: process.env.COOKIE_PARTITIONED !== 'false',
        }
      : {
          sameSite: process.env.COOKIE_SAME_SITE || 'lax',
        },
  },
  emailAndPassword: {
    enabled: true,
  },
  plugins: [username()],
  socialProviders,
  trustedOrigins: getAllowedOrigins(),
})

export function getEnabledSocialProviders() {
  return {
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    github: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
  }
}
