import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { cfFetch } from './cashfree.ts'

export type ReconcileStatus = 'paid' | 'pending' | 'failed' | 'expired' | 'mismatch' | 'not_found'
export interface ReconcileResult { status: ReconcileStatus; payment_id?: string | null; message?: string }

/**
 * Single source of truth for "did this order get paid?".
 * Never trusts the browser or the webhook body: it asks Cashfree's API for the
 * order + its payments and only then calls the atomic finalize_gateway_payment().
 * Safe to call any number of times (idempotent).
 */
export async function reconcileOrder(db: SupabaseClient, orderId: string): Promise<ReconcileResult> {
  const { data: order } = await db.from('payment_orders').select('*').eq('order_id', orderId).maybeSingle()
  if (!order) return { status: 'not_found' }
  if (order.status === 'paid') return { status: 'paid', payment_id: order.payment_id }
  if (order.status === 'amount_mismatch') return { status: 'mismatch', message: order.failure_reason }

  const [orderRes, paysRes] = await Promise.all([
    cfFetch(`/orders/${encodeURIComponent(orderId)}`),
    cfFetch(`/orders/${encodeURIComponent(orderId)}/payments`),
  ])
  if (orderRes.status === 404) return { status: 'not_found' } // never reached Cashfree (e.g. create failed)
  if (!orderRes.ok || !paysRes.ok) {
    throw new Error(`Cashfree lookup failed (${orderRes.status}/${paysRes.status})`)
  }

  const cfOrder: any = orderRes.data
  const payments: any[] = Array.isArray(paysRes.data) ? paysRes.data : []

  // Defence in depth: the order at Cashfree must be the one we created.
  if (cfOrder.order_id !== orderId || Number(cfOrder.order_amount) !== Number(order.amount)) {
    await db.from('payment_orders').update({ status: 'amount_mismatch', failure_reason: 'Cashfree order does not match our record', updated_at: new Date().toISOString() }).eq('id', order.id)
    return { status: 'mismatch', message: 'Order mismatch' }
  }

  const successes = payments
    .filter(p => p.payment_status === 'SUCCESS' && String(p.order_id ?? orderId) === orderId)
    .sort((a, b) => String(a.payment_time ?? a.payment_completion_time ?? '').localeCompare(String(b.payment_time ?? b.payment_completion_time ?? '')))

  if (cfOrder.order_status === 'PAID' && successes.length > 0) {
    const p = successes[0]
    const { data, error } = await db.rpc('finalize_gateway_payment', {
      p_order_id: orderId,
      p_cf_payment_id: String(p.cf_payment_id),
      p_paid_amount: Number(p.payment_amount),
      p_currency: p.payment_currency ?? 'INR',
      p_payment_group: p.payment_group ?? null,
      p_bank_reference: p.bank_reference ?? null,
      p_paid_at: p.payment_completion_time ?? p.payment_time ?? null,
    })
    if (error) throw new Error(`finalize failed: ${error.message}`)

    // More than one successful payment on one order (rare race): keep a trail so the
    // owner can refund the extra one from the Cashfree dashboard.
    for (const extra of successes.slice(1)) {
      await db.from('payment_webhook_events').upsert({
        dedupe_key: `duplicate_success:${extra.cf_payment_id}`, event_type: 'DUPLICATE_SUCCESS', order_id: orderId,
        cf_payment_id: String(extra.cf_payment_id), payload: extra, processed_at: new Date().toISOString(),
        error: 'Second successful payment on the same order — refund required',
      }, { onConflict: 'dedupe_key' })
    }

    const result = (data as any)?.result
    if (result === 'paid' || result === 'already_paid') return { status: 'paid', payment_id: (data as any).payment_id }
    if (result === 'amount_mismatch') return { status: 'mismatch', message: 'Amount mismatch' }
    return { status: 'not_found' }
  }

  if (['EXPIRED', 'TERMINATED', 'TERMINATION_REQUESTED'].includes(cfOrder.order_status)) {
    await db.from('payment_orders').update({ status: 'expired', updated_at: new Date().toISOString() }).eq('id', order.id).eq('status', 'created')
    return { status: 'expired' }
  }

  // Not paid (yet). Remember the latest failure reason, but keep the order open so the
  // tenant can retry on the same order without creating a second one.
  const failed = payments.filter(p => ['FAILED', 'USER_DROPPED', 'CANCELLED', 'VOID'].includes(p.payment_status))
  const pending = payments.some(p => p.payment_status === 'PENDING')
  if (failed.length > 0 && !pending) {
    const last = failed[failed.length - 1]
    await db.from('payment_orders').update({
      failure_reason: last.error_details?.error_description ?? last.payment_message ?? last.payment_status,
      updated_at: new Date().toISOString(),
    }).eq('id', order.id)
    return { status: 'failed', message: last.error_details?.error_description ?? last.payment_message }
  }
  return { status: 'pending' }
}
