// Server-side port of the app's rent ledger (src/lib/utils/index.ts:
// buildMonthlyLedger / applyAdvanceBalance / calculateLeaveRentAdjustment /
// calculateLateFee) so the payable amount is ALWAYS computed on the server and
// never trusted from the browser. Keep in sync if the client logic changes.

export function parseDateOnly(value: string | Date): Date {
  if (value instanceof Date) return value
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return new Date(value)
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

/** "Now" in India. Edge runtime TZ is UTC, so shifting by +5:30 makes the
 *  local getters behave exactly like an Indian user's device clock. */
export function istNow(): Date {
  return new Date(Date.now() + 5.5 * 3600 * 1000)
}

function calcLeaveAdjustment(monthLabel: string, monthlyRent: number, leaves: { start_date: string; end_date: string }[]): number {
  if (!leaves.length || !monthlyRent) return 0
  const monthDate = new Date(`1 ${monthLabel}`)
  const monthStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1)
  const monthEnd = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0)
  const daysInMonth = monthEnd.getDate()
  const perDay = monthlyRent / daysInMonth
  const intervals: Array<[number, number]> = []
  for (const l of leaves) {
    const start = parseDateOnly(l.start_date)
    const end = parseDateOnly(l.end_date)
    const os = start > monthStart ? start : monthStart
    const oe = end < monthEnd ? end : monthEnd
    if (oe >= os) intervals.push([os.getTime(), oe.getTime()])
  }
  intervals.sort((a, b) => a[0] - b[0])
  let leaveDays = 0
  let ms: number | null = null
  let me: number | null = null
  for (const [s, e] of intervals) {
    if (ms === null) { ms = s; me = e }
    else if (s <= (me as number) + 86400000) { me = Math.max(me as number, e) }
    else { leaveDays += Math.floor(((me as number) - ms) / 86400000) + 1; ms = s; me = e }
  }
  if (ms !== null) leaveDays += Math.floor(((me as number) - ms) / 86400000) + 1
  return Math.min(monthlyRent, Math.round(leaveDays * perDay))
}

interface LedgerMonth { label: string; amount: number; paid: number; status: 'paid' | 'partial' | 'pending'; adjustment: number }

function buildLedger(t: any, payments: any[], leaves: any[], today: Date): LedgerMonth[] {
  if (!t?.joining_date) return []
  const months: LedgerMonth[] = []
  const start = parseDateOnly(t.joining_date)
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1)
  const end = t.leaving_date && parseDateOnly(t.leaving_date) < today ? parseDateOnly(t.leaving_date) : today
  while (cursor <= end) {
    const label = cursor.toLocaleString('en-IN', { month: 'long', year: 'numeric' })
    const monthPayments = payments.filter(p => p.for_month === label && p.type === 'rent' && p.approval_status === 'approved')
    const paid = monthPayments.reduce((s, p) => s + Number(p.amount_received), 0)
    const adjustment = calcLeaveAdjustment(label, Number(t.monthly_rent), leaves)
    const amount = Number(t.monthly_rent) - adjustment
    months.push({ label, amount, paid, adjustment, status: paid >= amount ? 'paid' : paid > 0 ? 'partial' : 'pending' })
    cursor.setMonth(cursor.getMonth() + 1)
  }
  return months
}

function applyAdvance(months: LedgerMonth[], advance: number): LedgerMonth[] {
  let remaining = advance
  return months.map(m => {
    if (m.status === 'paid' || remaining <= 0) return m
    const applied = Math.min(m.amount - m.paid, remaining)
    if (applied <= 0) return m
    remaining -= applied
    const paid = m.paid + applied
    return { ...m, paid, status: paid >= m.amount ? 'paid' : 'partial' }
  })
}

export interface Quote { amount: number; lateFee: number; forMonth: string | null }

/** What the tenant owes right now for `kind`. Mirrors the portal's payAmountFor(). */
export function computeQuote(kind: 'rent' | 'deposit', args: {
  tenant: any; property: any; payments: any[]; leaves: any[]; extensions: any[]
}): Quote {
  const { tenant, property, payments, leaves, extensions } = args
  if (kind === 'deposit') {
    const amount = Math.max(0, Number(tenant.deposit_amount ?? 0) - Number(tenant.deposit_paid ?? 0))
    return { amount: round2(amount), lateFee: 0, forMonth: null }
  }

  const today = istNow()
  const advance = payments.filter(p => p.type === 'advance' && p.approval_status === 'approved').reduce((s, p) => s + Number(p.amount_received), 0)
  const months = applyAdvance(buildLedger(tenant, payments, leaves, today), advance)
  const oldest = months.find(m => m.status !== 'paid')
  if (!oldest) return { amount: 0, lateFee: 0, forMonth: null }

  let lateFee = 0
  const feePerDay = Number(property?.late_fee_per_day ?? 0)
  if (feePerDay > 0 && tenant.joining_date) {
    const monthDate = new Date(`1 ${oldest.label}`)
    const dueDay = parseDateOnly(tenant.joining_date).getDate()
    let dueDate = new Date(monthDate.getFullYear(), monthDate.getMonth(), dueDay)
    const ext = extensions.find((e: any) => e.for_month === oldest.label && e.status === 'approved')
    if (ext) {
      const extended = parseDateOnly(ext.requested_until)
      if (extended > dueDate) dueDate = extended
    }
    const overdue = Math.max(0, Math.floor((today.getTime() - dueDate.getTime()) / 86400000))
    const chargeable = Math.max(0, overdue - Number(property?.late_fee_grace_days ?? 0))
    lateFee = chargeable * feePerDay
  }
  const base = Math.max(0, oldest.amount - oldest.paid)
  return { amount: round2(base + lateFee), lateFee: round2(lateFee), forMonth: oldest.label }
}

export function round2(n: number): number { return Math.round(n * 100) / 100 }
