import { createClient } from '@/lib/supabase/client'
import { CASHFREE_MODE } from './config'

// ── Cashfree JS SDK v3 (official CDN, loaded on demand) ─────────────────────
// https://www.cashfree.com/docs/payments/online/web/redirect
declare global {
  interface Window {
    Cashfree?: (opts: { mode: 'sandbox' | 'production' }) => {
      checkout: (o: { paymentSessionId: string; redirectTarget?: string | HTMLElement }) => Promise<any>
    }
  }
}

let sdkPromise: Promise<void> | null = null
function loadSdk(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Browser only'))
  if (window.Cashfree) return Promise.resolve()
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = 'https://sdk.cashfree.com/js/v3/cashfree.js'
      s.async = true
      s.onload = () => resolve()
      s.onerror = () => { sdkPromise = null; reject(new Error('Could not load the payment window. Check your internet and try again.')) }
      document.head.appendChild(s)
    })
  }
  return sdkPromise
}

export async function openCashfreeCheckout(paymentSessionId: string): Promise<any> {
  await loadSdk()
  const cashfree = window.Cashfree!({ mode: CASHFREE_MODE })
  return cashfree.checkout({ paymentSessionId, redirectTarget: '_modal' })
}

// ── Edge Function calls (JWT of the signed-in tenant is attached automatically) ──
async function callFn<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const sb = createClient()
  const { data, error } = await sb.functions.invoke(name, { body })
  if (error) {
    let message = 'Something went wrong. Please try again.'
    try {
      const ctx = (error as any).context
      if (ctx && typeof ctx.json === 'function') {
        const j = await ctx.json()
        if (j?.error) message = j.error
      }
    } catch { /* keep default */ }
    throw Object.assign(new Error(message), { status: (error as any)?.context?.status })
  }
  return data as T
}

export interface CreatedOrder { order_id: string; payment_session_id: string; amount: number; mode: 'sandbox' | 'production'; reused?: boolean }
export interface VerifyResult { status: 'paid' | 'pending' | 'failed' | 'expired' | 'mismatch' | 'not_found'; payment_id?: string | null; amount?: number; kind?: 'rent' | 'deposit'; for_month?: string | null; message?: string }

export const createOrder = (kind: 'rent' | 'deposit') => callFn<CreatedOrder>('create-cashfree-order', { kind })
export const verifyOrder = (orderId: string) => callFn<VerifyResult>('verify-cashfree-payment', { order_id: orderId })

/** Poll until Cashfree confirms (UPI can take a few seconds to settle). */
export async function verifyUntilSettled(orderId: string, attempts = 8, delayMs = 2500): Promise<VerifyResult> {
  let last: VerifyResult = { status: 'pending' }
  for (let i = 0; i < attempts; i++) {
    last = await verifyOrder(orderId)
    if (last.status !== 'pending') return last
    await new Promise(r => setTimeout(r, delayMs))
  }
  return last
}
