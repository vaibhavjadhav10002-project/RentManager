import { corsHeaders, json } from '../_shared/cors.ts'
import { getCaller, serviceClient } from '../_shared/db.ts'
import { reconcileOrder } from '../_shared/reconcile.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const caller = await getCaller(req)
    if (!caller) return json({ error: 'Please sign in again.' }, 401)

    const body = await req.json().catch(() => ({}))
    const orderId = typeof body?.order_id === 'string' ? body.order_id : ''
    if (!/^[A-Za-z0-9_-]{8,60}$/.test(orderId)) return json({ error: 'Invalid order.' }, 400)

    const db = serviceClient()

    // Only the tenant who owns the order may check it.
    const { data: order } = await db.from('payment_orders').select('order_id, tenant_id, amount, kind, for_month').eq('order_id', orderId).maybeSingle()
    if (!order) return json({ error: 'Order not found.' }, 404)
    const { data: tenant } = await db.from('tenants').select('id').eq('id', order.tenant_id).eq('auth_user_id', caller.id).maybeSingle()
    if (!tenant) return json({ error: 'Order not found.' }, 404)

    const result = await reconcileOrder(db, orderId)
    return json({ ...result, amount: Number(order.amount), kind: order.kind, for_month: order.for_month })
  } catch (e) {
    console.error('[verify] unexpected', e)
    return json({ error: 'Could not confirm the payment right now. It will update automatically.' }, 500)
  }
})
