import type { SupabaseClient } from '@supabase/supabase-js'
import { differenceInDays, format } from 'date-fns'
import { getRentOutstandingSummary, parseDateOnly, formatINR } from '@/lib/utils'
import { renderTemplate } from '@/lib/communication/templateEngine'
import { sendPushToUsers } from '@/lib/push/serverPush'

/**
 * Automatic rent reminders.
 *  - Runs daily from /api/cron/rent-reminders (and on demand from the owner's Inbox → Settings).
 *  - Uses the SAME ledger as the rest of the app (getRentOutstandingSummary → oldest unpaid month,
 *    after advances + approved leave adjustments) and honours approved due-date extensions.
 *  - Stages per bill: N days before due · on due date · X days overdue (configurable). Exactly ONE
 *    message is sent per tenant per run: the latest stage that has been reached and not yet sent.
 *  - Channels: Push to the tenant (free, automatic). WhatsApp can't be sent automatically for free,
 *    so a ready-to-send message is queued in the owner's Inbox → WhatsApp tab (one tap to send).
 *  - Idempotent: a row in auto_reminder_log is claimed BEFORE sending (unique per tenant+month+stage).
 */

const FALLBACK: Record<string, string> = {
  rent_reminder: 'Hi {{Tenant Name}}, this is a reminder that your rent of {{Amount}} for {{Property Name}} is due on {{Due Date}}. Please pay at your earliest convenience. — {{Owner Name}}',
  due_today: 'Hi {{Tenant Name}}, your rent of {{Amount}} for {{Property Name}}, Room {{Room Number}} is due today. Thank you! — {{Owner Name}}',
  overdue: 'Hi {{Tenant Name}}, your rent payment of {{Amount}} for {{Property Name}} is now overdue. Please clear it soon to avoid late fees. — {{Owner Name}}',
}

interface Stage { key: string; offset: number; category: 'rent_reminder' | 'due_today' | 'overdue' }

export interface ReminderRunSummary {
  dryRun: boolean
  properties: number
  tenantsChecked: number
  pushSent: number
  whatsappQueued: number
  items: { tenant: string; property: string; stage: string; amount: number; push: boolean; whatsapp: boolean }[]
}

const DEFAULTS = { whatsapp_enabled: true, push_enabled: true, auto_before_days: 3, auto_on_due: true, auto_overdue_days: [1, 3, 7] }

function istToday(now: Date): Date {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000)
  return new Date(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate())
}

function buildStages(s: { auto_before_days: number; auto_on_due: boolean; auto_overdue_days: number[] }): Stage[] {
  const out: Stage[] = []
  if (s.auto_before_days > 0) out.push({ key: 'before', offset: -s.auto_before_days, category: 'rent_reminder' })
  if (s.auto_on_due) out.push({ key: 'due', offset: 0, category: 'due_today' })
  for (const n of [...new Set(s.auto_overdue_days ?? [])].filter(n => n > 0 && n <= 60).sort((a, b) => a - b)) {
    out.push({ key: `overdue_${n}`, offset: n, category: 'overdue' })
  }
  return out.sort((a, b) => a.offset - b.offset)
}

export async function runRentReminders(sb: SupabaseClient, opts: { propertyIds?: string[]; force?: boolean; dryRun?: boolean; now?: Date } = {}): Promise<ReminderRunSummary> {
  const now = opts.now ?? new Date()
  const today = istToday(now)
  const summary: ReminderRunSummary = { dryRun: !!opts.dryRun, properties: 0, tenantsChecked: 0, pushSent: 0, whatsappQueued: 0, items: [] }

  // Which properties to process
  let q = sb.from('communication_settings').select('*')
  if (opts.propertyIds?.length) q = q.in('property_id', opts.propertyIds)
  else q = q.eq('auto_reminders_enabled', true)
  const { data: settingsRows } = await q
  const byProperty = new Map<string, any>((settingsRows ?? []).map(s => [s.property_id, s]))
  const propertyIds = opts.propertyIds?.length ? opts.propertyIds : [...byProperty.keys()]

  for (const pid of propertyIds) {
    const settings = { ...DEFAULTS, ...(byProperty.get(pid) ?? {}) }
    if (!opts.force && !settings.auto_reminders_enabled) continue
    const stages = buildStages(settings)
    if (stages.length === 0) continue

    const { data: property } = await sb.from('properties').select('id, name, owner_id').eq('id', pid).maybeSingle()
    if (!property) continue
    summary.properties++

    const [{ data: owner }, { data: tenants }] = await Promise.all([
      sb.from('profiles').select('full_name').eq('id', property.owner_id).maybeSingle(),
      sb.from('tenants').select('id, name, phone, auth_user_id, joining_date, leaving_date, monthly_rent, status, room:rooms(room_number)').eq('property_id', pid).eq('status', 'active'),
    ])
    if (!tenants?.length) continue
    const ids = tenants.map(t => t.id)

    const [{ data: pays }, { data: leaves }, { data: exts }, { data: logs }, { data: templates }] = await Promise.all([
      sb.from('payments').select('tenant_id, for_month, type, approval_status, amount_received').in('tenant_id', ids).eq('approval_status', 'approved').in('type', ['rent', 'advance']),
      sb.from('leave_requests').select('tenant_id, start_date, end_date').in('tenant_id', ids).eq('status', 'approved'),
      sb.from('rent_extension_requests').select('tenant_id, for_month, requested_until').in('tenant_id', ids).eq('status', 'approved'),
      sb.from('auto_reminder_log').select('tenant_id, for_month, stage').in('tenant_id', ids),
      sb.from('message_templates').select('id, category, body').eq('property_id', pid).eq('channel', 'whatsapp').in('category', ['rent_reminder', 'due_today', 'overdue']),
    ])
    const logKey = new Set((logs ?? []).map(l => `${l.tenant_id}|${l.for_month}|${l.stage}`))
    const tplByCat = new Map<string, { id: string; body: string }>()
    for (const t of templates ?? []) if (!tplByCat.has(t.category)) tplByCat.set(t.category, { id: t.id, body: t.body })

    let pushedToTenants = 0
    let queuedHere = 0

    for (const t of tenants) {
      summary.tenantsChecked++
      // Don't nag someone who just moved in.
      if (t.joining_date && differenceInDays(today, parseDateOnly(t.joining_date)) < 3) continue

      const tp = (pays ?? []).filter(p => p.tenant_id === t.id)
      const tl = (leaves ?? []).filter(l => l.tenant_id === t.id)
      const { oldestUnpaidMonth } = getRentOutstandingSummary(
        { joining_date: t.joining_date, leaving_date: t.leaving_date, monthly_rent: Number(t.monthly_rent) } as any,
        tp as any, tl as any,
      )
      if (!oldestUnpaidMonth) continue
      const remaining = Math.max(0, oldestUnpaidMonth.amount - oldestUnpaidMonth.paid)
      if (remaining <= 0) continue

      // Due date for that month (join-day each month), pushed out by an approved extension.
      const monthDate = new Date(`1 ${oldestUnpaidMonth.label}`)
      let dueDate = new Date(monthDate.getFullYear(), monthDate.getMonth(), parseDateOnly(t.joining_date).getDate())
      const ext = (exts ?? []).find(e => e.tenant_id === t.id && e.for_month === oldestUnpaidMonth.label)
      if (ext) { const extended = parseDateOnly(ext.requested_until); if (extended > dueDate) dueDate = extended }

      const daysFromDue = differenceInDays(today, dueDate)
      const passed = stages.filter(s => s.offset <= daysFromDue)
      if (passed.length === 0) continue
      const latest = passed[passed.length - 1]
      const k = (stage: string) => `${t.id}|${oldestUnpaidMonth.label}|${stage}`
      if (logKey.has(k(latest.key))) continue

      const room: any = Array.isArray(t.room) ? t.room[0] : t.room
      const tpl = tplByCat.get(latest.category)
      const message = renderTemplate(tpl?.body ?? FALLBACK[latest.category], {
        'Tenant Name': t.name, 'Property Name': property.name, 'Room Number': room?.room_number ?? '',
        'Amount': formatINR(remaining), 'Due Date': format(dueDate, 'd MMM yyyy'), 'Owner Name': owner?.full_name ?? 'Your PG owner',
      })

      const canPush = settings.push_enabled && !!t.auth_user_id
      const canWhatsapp = settings.whatsapp_enabled && !!t.phone
      const item = { tenant: t.name, property: property.name, stage: latest.key, amount: remaining, push: canPush, whatsapp: canWhatsapp }

      if (opts.dryRun) { summary.items.push(item); continue }

      // Claim the stage first (unique constraint) so a retry/overlap can never double-send.
      const claim = await sb.from('auto_reminder_log').insert({ property_id: pid, tenant_id: t.id, for_month: oldestUnpaidMonth.label, stage: latest.key }).select('id').single()
      if (claim.error) continue
      // Earlier stages we jumped over (e.g. cron was down) are recorded as skipped.
      const skipped = passed.slice(0, -1).filter(s => !logKey.has(k(s.key)))
      if (skipped.length) {
        await sb.from('auto_reminder_log').upsert(skipped.map(s => ({ property_id: pid, tenant_id: t.id, for_month: oldestUnpaidMonth.label, stage: s.key, skipped: true })), { onConflict: 'tenant_id,for_month,stage', ignoreDuplicates: true })
      }

      let pushed = false
      if (canPush) {
        const title = latest.key === 'before' ? 'Rent due soon' : latest.key === 'due' ? 'Rent due today' : 'Rent overdue'
        const body = latest.key === 'before'
          ? `${formatINR(remaining)} for ${oldestUnpaidMonth.label} is due on ${format(dueDate, 'd MMM')}. Tap to pay.`
          : latest.key === 'due'
            ? `${formatINR(remaining)} for ${oldestUnpaidMonth.label} is due today. Tap to pay.`
            : `${formatINR(remaining)} for ${oldestUnpaidMonth.label} is overdue by ${Math.max(1, daysFromDue)} day(s). Tap to pay.`
        try { const r = await sendPushToUsers(sb, [t.auth_user_id!], { title, body, url: '/portal', tag: `rent-${t.id}` }); pushed = r.sent > 0 || r.logged > 0 } catch { pushed = false }
        if (pushed) { summary.pushSent++; pushedToTenants++ }
      }

      let queued = false
      if (canWhatsapp) {
        const ins = await sb.from('communication_queue').insert({ property_id: pid, tenant_id: t.id, template_id: tpl?.id ?? null, channel: 'whatsapp', rendered_message: message, status: 'pending' })
        queued = !ins.error
        if (queued) { summary.whatsappQueued++; queuedHere++ }
      }
      await sb.from('auto_reminder_log').update({ push_sent: pushed, queued_whatsapp: queued }).eq('id', claim.data.id)
      summary.items.push({ ...item, push: pushed, whatsapp: queued })
    }

    // Tell the owner what happened (only when something was done).
    if (!opts.dryRun && (pushedToTenants > 0 || queuedHere > 0) && settings.push_enabled) {
      const bits = [] as string[]
      if (pushedToTenants) bits.push(`${pushedToTenants} tenant${pushedToTenants > 1 ? 's' : ''} notified`)
      if (queuedHere) bits.push(`${queuedHere} WhatsApp message${queuedHere > 1 ? 's' : ''} ready to send`)
      await sendPushToUsers(sb, [property.owner_id], { title: `Rent reminders · ${property.name}`, body: `${bits.join(', ')}. Open Inbox → WhatsApp to send.`, url: '/inbox', tag: `reminders-${pid}` }).catch(() => {})
    }
    if (!opts.dryRun) await sb.from('communication_settings').update({ last_auto_run_at: new Date().toISOString() }).eq('property_id', pid)
  }
  return summary
}
