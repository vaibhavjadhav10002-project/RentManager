import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createClient as createServerClient } from '@/lib/supabase/server'
import { runRentReminders } from '@/lib/reminders/runner'

export const runtime = 'nodejs'
export const maxDuration = 120

/** Owner-triggered preview / "send now" for ONE of their own properties (same engine as the daily cron). */
export async function POST(req: NextRequest) {
  const authed = await createServerClient()
  const { data: { user } } = await authed.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: 'Server not configured' }, { status: 500 })

  const { propertyId, dryRun } = await req.json().catch(() => ({}))
  if (typeof propertyId !== 'string') return NextResponse.json({ error: 'propertyId required' }, { status: 400 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const [{ data: profile }, { data: property }] = await Promise.all([
    sb.from('profiles').select('role').eq('id', user.id).maybeSingle(),
    sb.from('properties').select('id, owner_id').eq('id', propertyId).maybeSingle(),
  ])
  if (!property || (property.owner_id !== user.id && profile?.role !== 'super_admin')) {
    return NextResponse.json({ error: 'Not your property' }, { status: 403 })
  }
  try {
    const summary = await runRentReminders(sb, { propertyIds: [propertyId], force: true, dryRun: !!dryRun })
    return NextResponse.json({ ok: true, ...summary })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? 'Failed' }, { status: 500 })
  }
}
