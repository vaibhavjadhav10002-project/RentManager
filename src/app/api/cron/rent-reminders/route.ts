import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { runRentReminders } from '@/lib/reminders/runner'

export const runtime = 'nodejs'
export const maxDuration = 300

/**
 * Scheduled by vercel.json once a day (03:30 UTC = 9:00 AM IST). Vercel sends
 * `Authorization: Bearer $CRON_SECRET` on cron requests — anything else gets 401.
 */
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: 'Missing SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 })
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  try {
    const summary = await runRentReminders(sb)
    return NextResponse.json({ ok: true, ...summary, items: summary.items.length })
  } catch (e: any) {
    console.error('[cron/rent-reminders]', e)
    return NextResponse.json({ error: e?.message ?? 'Failed' }, { status: 500 })
  }
}
