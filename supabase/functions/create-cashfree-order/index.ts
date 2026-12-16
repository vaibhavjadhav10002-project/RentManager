import { corsHeaders, json } from '../_shared/cors.ts'
import { getCaller, serviceClient } from '../_shared/db.ts'
import { CF_ENV, cfFetch } from '../_shared/cashfree.ts'
import { computeQuote } from '../_shared/ledger.ts'
import { reconcileOrder } from '../_shared/reconcile.ts'

const ORDER_TTL_MIN = 30

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const caller = await getCaller(req)
    if (!caller) return json({ error: 'Please sign in again.' }, 401)

    const body = await req.json().catch(() => ({}))
    const kind = body?.kind
    if (kind !== 'rent' && kind !== 'deposit') return json({ error: 'Invalid payment type.' }, 400)

    const db = serviceClient()

    // The caller must be an ACTIVE tenant; everything below is derived from the DB, never from the client.
    const { data: tenant } = await db.from('tenants').select('*').eq('auth_user_id', caller.id).maybeSingle()
    if (!tenant) return json({ error: 'Tenant account not found.' }, 403)
    if (tenant.status !== 'active') return json({ error: 'Only active tenants can pay online.' }, 403)

    // Basic abuse guard.
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    const { count } = await db.from('payment_orders').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id).gte('created_at', since)
    if ((count ?? 0) >= 8) return json({ error: 'Too many attempts. Please wait a few minutes and try again.' }, 429)

    const [{ data: property }, { data: payments }, { data: leaves }, { data: extensions }] = await Promise.all([
      db.from('properties').select('name, late_fee_per_day, late_fee_grace_days').eq('id', tenant.property_id).single(),
      db.from('payments').select('for_month, type, approval_status, amount_received, payment_date').eq('tenant_id', tenant.id),
      db.from('leave_requests').select('start_date, end_date').eq('tenant_id', tenant.id).eq('status', 'approved'),
      db.from('rent_extension_requests').select('for_month, requested_until, status').eq('tenant_id', tenant.id).eq('status', 'approved'),
    ])

    const quote = computeQuote(kind, { tenant, property, payments: payments ?? [], leaves: leaves ?? [], extensions: extensions ?? [] })
    if (quote.amount <= 0) return json({ error: kind === 'rent' ? 'No rent is due right now.' : 'No deposit is pending.' }, 409)

    // A manual "I've paid" claim is already waiting for the owner → don't let them pay twice.
    const { data: pendingClaims } = await db.from('payments').select('id, for_month')
      .eq('tenant_id', tenant.id).eq('type', kind).eq('approval_status', 'pending_approval')
    if ((pendingClaims ?? []).some(p => kind === 'deposit' || p.for_month === quote.forMonth)) {
      return json({ error: 'A payment for this is already waiting for owner approval. Please wait for it to be decided.' }, 409)
    }

    // Expire open orders whose time ran out locally.
    await db.from('payment_orders').update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('tenant_id', tenant.id).eq('kind', kind).eq('status', 'created').lt('expires_at', new Date().toISOString())

    // Re-use an open order for the same bill (prevents duplicate orders / double payment).
    let openQuery = db.from('payment_orders').select('*').eq('tenant_id', tenant.id).eq('kind', kind).eq('status', 'created')
    openQuery = quote.forMonth ? openQuery.eq('for_month', quote.forMonth) : openQuery.is('for_month', null)
    const { data: open } = await openQuery.maybeSingle()
    if (open) {
      // It may already have been paid (webhook lag) → settle it first.
      const settled = await reconcileOrder(db, open.order_id)
      if (settled.status === 'paid') return json({ error: 'This bill was just paid. Refreshing your dues.', already_paid: true }, 409)
      if (settled.status === 'pending' || settled.status === 'failed') {
        const cf = await cfFetch(`/orders/${encodeURIComponent(open.order_id)}`)
        if (cf.ok && cf.data?.order_status === 'ACTIVE' && cf.data?.payment_session_id && Number(open.amount) === quote.amount) {
          return json({ order_id: open.order_id, payment_session_id: cf.data.payment_session_id, amount: Number(open.amount), mode: CF_ENV, reused: true })
        }
        // Amount changed or the order is dead → retire it and fall through to a fresh one.
        await db.from('payment_orders').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', open.id).eq('status', 'created')
      } else {
        await db.from('payment_orders').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', open.id).eq('status', 'created')
      }
    }

    // Customer details required by Cashfree.
    const phone = String(tenant.phone ?? '').replace(/\D/g, '').slice(-10)
    if (!/^[6-9]\d{9}$/.test(phone)) {
      return json({ error: 'Please ask your owner to add a valid 10-digit mobile number to your profile.' }, 422)
    }
    const email = typeof tenant.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tenant.email) ? tenant.email : undefined

    const orderId = `rnt_${crypto.randomUUID().replace(/-/g, '')}`
    const expiresAt = new Date(Date.now() + ORDER_TTL_MIN * 60 * 1000)
    const appBase = (Deno.env.get('APP_BASE_URL') ?? '').replace(/\/$/, '')
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!

    // Reserve the order row first: the partial unique index guarantees only one open order per bill,
    // even if two requests arrive at the same moment.
    const { error: insErr } = await db.from('payment_orders').insert({
      order_id: orderId, environment: CF_ENV, tenant_id: tenant.id, property_id: tenant.property_id,
      kind, for_month: quote.forMonth, amount: quote.amount, late_fee_amount: quote.lateFee,
      expires_at: expiresAt.toISOString(),
    })
    if (insErr) {
      if (insErr.code === '23505') return json({ error: 'A payment for this bill is already in progress.' }, 409)
      throw insErr
    }

    const cf = await cfFetch('/orders', {
      method: 'POST',
      idempotencyKey: orderId,
      body: {
        order_id: orderId,
        order_amount: quote.amount,
        order_currency: 'INR',
        customer_details: {
          customer_id: String(tenant.id),
          customer_name: String(tenant.name ?? 'Tenant').slice(0, 100),
          customer_phone: phone,
          ...(email ? { customer_email: email } : {}),
        },
        order_meta: {
          return_url: appBase ? `${appBase}/portal?cf_order_id={order_id}` : undefined,
          notify_url: `${supabaseUrl}/functions/v1/cashfree-webhook`,
        },
        order_expiry_time: expiresAt.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        order_note: `${kind === 'rent' ? 'Rent' : 'Deposit'}${quote.forMonth ? ` - ${quote.forMonth}` : ''} - ${property?.name ?? 'PG'}`.slice(0, 200),
        order_tags: { kind, ...(quote.forMonth ? { for_month: quote.forMonth } : {}) },
      },
    })

    if (!cf.ok || !cf.data?.payment_session_id) {
      console.error('[create-order] Cashfree error', cf.status, JSON.stringify(cf.data))
      await db.from('payment_orders').update({ status: 'failed', failure_reason: String(cf.data?.message ?? 'Could not create order'), updated_at: new Date().toISOString() }).eq('order_id', orderId)
      return json({ error: 'Could not start the payment. Please try again in a moment.' }, 502)
    }

    return json({ order_id: orderId, payment_session_id: cf.data.payment_session_id, amount: quote.amount, mode: CF_ENV })
  } catch (e) {
    console.error('[create-order] unexpected', e)
    return json({ error: 'Something went wrong. Please try again.' }, 500)
  }
})
