// Thin Cashfree PG client. Secrets are read from Edge Function secrets only
// (supabase secrets set CASHFREE_APP_ID=... CASHFREE_SECRET_KEY=...) and are
// never sent to the browser.
// Docs: https://www.cashfree.com/docs/api-reference/payments/latest/orders/create

export const CF_ENV: 'sandbox' | 'production' =
  (Deno.env.get('CASHFREE_ENV') ?? 'sandbox').toLowerCase() === 'production' ? 'production' : 'sandbox'

export const CF_BASE = CF_ENV === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg'
const API_VERSION = Deno.env.get('CASHFREE_API_VERSION') ?? '2025-01-01'

function creds() {
  const id = Deno.env.get('CASHFREE_APP_ID')
  const secret = Deno.env.get('CASHFREE_SECRET_KEY')
  if (!id || !secret) throw new Error('Cashfree credentials are not configured')
  return { id, secret }
}

export async function cfFetch<T = any>(path: string, init: { method?: string; body?: unknown; idempotencyKey?: string } = {}): Promise<{ ok: boolean; status: number; data: T }> {
  const { id, secret } = creds()
  const headers: Record<string, string> = {
    'x-client-id': id,
    'x-client-secret': secret,
    'x-api-version': API_VERSION,
    'x-request-id': crypto.randomUUID(),
    accept: 'application/json',
  }
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  if (init.idempotencyKey) headers['x-idempotency-key'] = init.idempotencyKey
  const res = await fetch(`${CF_BASE}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data: data as T }
}

/** Cashfree webhook signature = base64(HMAC-SHA256(timestamp + rawBody, clientSecret)). */
export async function verifyWebhookSignature(rawBody: string, timestamp: string | null, signature: string | null): Promise<boolean> {
  if (!timestamp || !signature) return false
  const { secret } = creds()
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(timestamp + rawBody)))
  let bin = ''
  for (const b of mac) bin += String.fromCharCode(b)
  const expected = btoa(bin)
  // constant-time compare
  if (expected.length !== signature.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i)
  return diff === 0
}
