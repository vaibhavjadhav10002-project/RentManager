import type { SupabaseClient } from '@supabase/supabase-js'
import webpush from 'web-push'
import { sendFcmNotifications } from '@/lib/fcm'

// Server-only push helper for background jobs (cron) that have no logged-in user.
// Same delivery paths as /api/push/send (Web Push + Android FCM) and the same
// notification_log history; the authenticated route is left untouched.
const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
const vapidPrivate = process.env.VAPID_PRIVATE_KEY
if (vapidPublic && vapidPrivate) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:owner@example.com', vapidPublic, vapidPrivate)
}

export async function sendPushToUsers(
  sb: SupabaseClient,
  userIds: string[],
  msg: { title: string; body: string; url?: string; tag?: string }
): Promise<{ sent: number; logged: number }> {
  const ids = [...new Set(userIds.filter(Boolean))]
  if (ids.length === 0) return { sent: 0, logged: 0 }
  const url = msg.url ?? '/'

  await sb.from('notification_log').insert(ids.map(user_id => ({ user_id, title: msg.title, body: msg.body, url })))

  const { data: subs } = await sb
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth_key, native_token, native_platform')
    .in('user_id', ids)
  if (!subs || subs.length === 0) return { sent: 0, logged: ids.length }

  let sent = 0
  if (vapidPublic && vapidPrivate) {
    const webSubs = subs.filter(s => s.p256dh && s.auth_key)
    const results = await Promise.allSettled(webSubs.map(sub =>
      webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh!, auth: sub.auth_key! } }, JSON.stringify({ title: msg.title, body: msg.body, url, tag: msg.tag }))
    ))
    const dead: string[] = []
    results.forEach((r, i) => {
      if (r.status === 'rejected') { const c = (r.reason as any)?.statusCode; if (c === 404 || c === 410) dead.push(webSubs[i].endpoint) }
      else sent++
    })
    if (dead.length) await sb.from('push_subscriptions').delete().in('endpoint', dead)
  }

  const android = subs.filter(s => s.native_token && s.native_platform === 'android')
  if (android.length && process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const r = await sendFcmNotifications(android.map(s => s.native_token!), { title: msg.title, body: msg.body, url, tag: msg.tag })
    sent += r.sent
    if (r.deadTokens.length) await sb.from('push_subscriptions').delete().in('native_token', r.deadTokens)
  }
  return { sent, logged: ids.length }
}
