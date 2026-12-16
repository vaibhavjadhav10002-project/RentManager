import { serviceClient } from '../_shared/db.ts'
import { verifyWebhookSignature } from '../_shared/cashfree.ts'
import { reconcileOrder } from '../_shared/reconcile.ts'

// Cashfree -> us (server to server). Configure in Cashfree Dashboard → Developers → Webhooks:
//   https://<project-ref>.supabase.co/functions/v1/cashfree-webhook
// The payload is NEVER trusted for money decisions: after the HMAC check we
// re-fetch the order from Cashfree's API (reconcileOrder) and only that
// confirmed result can mark rent as PAID.

const text = (body: string, status: number) => new Response(body, { status })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return text('Method not allowed', 405)

  const rawBody = await req.text() // must stay unparsed for the signature
  const ok = await verifyWebhookSignature(rawBody, req.headers.get('x-webhook-timestamp'), req.headers.get('x-webhook-signature'))
  if (!ok) {
    console.warn('[webhook] invalid signature')
    return text('Invalid signature', 401)
  }

  let payload: any
  try { payload = JSON.parse(rawBody) } catch { return text('Bad payload', 400) }

  const type: string = String(payload?.type ?? '')
  const orderId: string | undefined = payload?.data?.order?.order_id
  const cfPaymentId = payload?.data?.payment?.cf_payment_id != null ? String(payload.data.payment.cf_payment_id) : ''
  const payStatus: string = String(payload?.data?.payment?.payment_status ?? '')

  // Dashboard "Test webhook" pings and non-payment events: acknowledge.
  if (!orderId || !type.includes('PAYMENT')) return text('OK', 200)

  const db = serviceClient()
  const dedupeKey = `${type}:${orderId}:${cfPaymentId}:${payStatus}`

  const { data: existing } = await db.from('payment_webhook_events').select('id, processed_at').eq('dedupe_key', dedupeKey).maybeSingle()
  if (existing?.processed_at) return text('Duplicate', 200)
  if (!existing) {
    await db.from('payment_webhook_events').insert({ dedupe_key: dedupeKey, event_type: type, order_id: orderId, cf_payment_id: cfPaymentId || null, payload })
  }

  try {
    const result = await reconcileOrder(db, orderId)
    await db.from('payment_webhook_events').update({ processed_at: new Date().toISOString(), error: result.status === 'mismatch' ? 'amount mismatch' : null }).eq('dedupe_key', dedupeKey)
    return text('OK', 200)
  } catch (e) {
    console.error('[webhook] reconcile failed', e)
    await db.from('payment_webhook_events').update({ error: String((e as Error).message ?? e).slice(0, 500) }).eq('dedupe_key', dedupeKey)
    return text('Retry', 500) // non-2xx → Cashfree retries later
  }
})
