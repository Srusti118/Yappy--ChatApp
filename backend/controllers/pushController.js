import webpush from 'web-push'
import PushSubscription from '../models/pushSubscriptionModel.js'
import AppError from '../utils/AppError.js'

const isRealValue = (val) => Boolean(val && !String(val).trim().startsWith('your_'))

const isVapidConfigured = Boolean(
  isRealValue(process.env.VAPID_PUBLIC_KEY) &&
  isRealValue(process.env.VAPID_PRIVATE_KEY)
)

if (isVapidConfigured) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:admin@yappy.app',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  )
}

export async function getVapidPublicKey(req, res) {
  const publicKey = process.env.VAPID_PUBLIC_KEY
  if (!isVapidConfigured || !publicKey) {
    throw new AppError('VAPID public key not configured on server', 500)
  }
  res.json({ publicKey })
}

export async function subscribe(req, res) {
  const { endpoint, keys } = req.body
  const userId = req.userId

  if (!endpoint || !keys || !keys.p256dh || !keys.auth) {
    throw new AppError('Invalid subscription payload: endpoint and keys are required', 400)
  }

  const subscription = await PushSubscription.findOneAndUpdate(
    { endpoint },
    { userId, keys },
    { returnDocument: 'after', upsert: true }
  )

  res.status(201).json({
    message: 'Subscription saved successfully',
    subscriptionId: subscription._id,
  })
}

export async function unsubscribe(req, res) {
  const { endpoint } = req.body
  const userId = req.userId

  if (!endpoint) {
    throw new AppError('Endpoint is required to unsubscribe', 400)
  }

  const result = await PushSubscription.findOneAndDelete({ userId, endpoint })

  if (!result) {
    throw new AppError('Subscription not found', 404)
  }

  res.json({ message: 'Subscription removed successfully' })
}

export async function sendPushToUser(userId, payloadObj) {
  if (!isVapidConfigured) return { total: 0, sent: 0 }

  const subscriptions = await PushSubscription.find({ userId })
  if (subscriptions.length === 0) return { total: 0, sent: 0 }

  const notificationPayload = JSON.stringify(payloadObj)
  let sentCount = 0

  await Promise.all(
    subscriptions.map(async (sub) => {
      const pushSubscription = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
        },
      }

      try {
        await webpush.sendNotification(pushSubscription, notificationPayload)
        sentCount++
      } catch (error) {
        if (error.statusCode === 410 || error.statusCode === 404) {
          await PushSubscription.findByIdAndDelete(sub._id)
        } else {
          console.error('[Push] Delivery failed:', error.statusCode || '', error.message)
        }
      }
    })
  )

  return { total: subscriptions.length, sent: sentCount }
}

export async function sendTestNotification(req, res) {
  const userId = req.userId
  const subscriptions = await PushSubscription.find({ userId })

  if (subscriptions.length === 0) {
    throw new AppError('No active subscriptions found for this user', 404)
  }

  const { sent } = await sendPushToUser(userId, {
    title: 'Yappy Notification!',
    body: 'Test push notification received successfully.',
    url: '/',
  })

  res.json({
    message: 'Test notifications sent successfully',
    totalSubscribers: subscriptions.length,
    successfulDeliveries: sent,
  })
}
