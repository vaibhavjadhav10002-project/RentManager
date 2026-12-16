'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookUser, Plus, Search, ChevronRight, AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { useProperty } from '@/components/shared/PropertyContext'
import { OwnerEmptyState } from '@/components/owner/ui'
import { OwnerListSkeleton } from '@/components/shared/Skeleton'
import { getRegisterList, missingItems } from '@/lib/register/api'
import { formatDate, friendlyErrorMessage, cn } from '@/lib/utils'
import CheckInSheet from '@/components/register/CheckInSheet'
import RecordSheet from '@/components/register/RecordSheet'

type Filter = 'all' | 'active' | 'out' | 'incomplete'

export default function RegisterPage() {
  const { activeId, properties, active } = useProperty()
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [checkIn, setCheckIn] = useState(false)
  const [pickProp, setPickProp] = useState('')
  const [open, setOpen] = useState<any | null>(null)

  const propIds = useMemo(() => activeId === 'all' ? properties.map(p => p.id) : [activeId], [activeId, properties])
  const propName = (id: string) => properties.find(p => p.id === id)?.name ?? active?.name ?? 'PG'

  const load = useCallback(async () => {
    if (!propIds.length || propIds.some(i => !i)) { setRows([]); setLoading(false); return }
    try { setRows(await getRegisterList(propIds)) } catch (e) { toast.error(friendlyErrorMessage(e)) }
    setLoading(false)
  }, [propIds])
  useEffect(() => { setLoading(true); load() }, [load])

  const counts = useMemo(() => ({
    all: rows.length,
    active: rows.filter(r => r.status !== 'left').length,
    out: rows.filter(r => r.status === 'left').length,
    incomplete: rows.filter(r => missingItems(r).length > 0).length,
  }), [rows])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter(r => {
      if (filter === 'active' && r.status === 'left') return false
      if (filter === 'out' && r.status !== 'left') return false
      if (filter === 'incomplete' && missingItems(r).length === 0) return false
      if (!s) return true
      return [r.name, r.phone, r.room?.room_number].some(v => String(v ?? '').toLowerCase().includes(s))
    }).sort((a, b) => (a.status === 'left' ? 1 : 0) - (b.status === 'left' ? 1 : 0) || String(b.joining_date).localeCompare(String(a.joining_date)))
  }, [rows, q, filter])

  function startCheckIn() {
    if (properties.length === 0) { toast.error('Add a property first'); return }
    setPickProp(activeId === 'all' ? properties[0].id : activeId); setCheckIn(true)
  }

  const chips: { k: Filter; label: string }[] = [
    { k: 'all', label: `All ${counts.all}` }, { k: 'active', label: `Active ${counts.active}` },
    { k: 'out', label: `Checked out ${counts.out}` }, { k: 'incomplete', label: `Incomplete ${counts.incomplete}` },
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] sm:text-2xl font-extrabold tracking-tight text-owner-fg">Tenant register</h1>
          <p className="text-sm text-owner-muted mt-1">Digital check-in records with private documents and full stay history.</p>
        </div>
        <button onClick={startCheckIn} className="shrink-0 h-11 px-4 rounded-2xl bg-owner-primary text-white text-sm font-bold flex items-center gap-1.5 active:scale-[0.97]"><Plus className="h-4 w-4" /> Check-in</button>
      </div>

      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-owner-muted-subtle" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, mobile or room" className="w-full h-11 rounded-2xl border border-owner-border bg-owner-surface pl-10 pr-4 text-sm focus:border-owner-primary focus:outline-none" />
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 hide-scrollbar">
        {chips.map(c => (
          <button key={c.k} onClick={() => setFilter(c.k)} className={cn('shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-semibold transition-all', filter === c.k ? 'bg-owner-primary text-white shadow-owner-sm' : 'bg-owner-surface border border-owner-border text-owner-muted')}>{c.label}</button>
        ))}
      </div>

      {loading ? <OwnerListSkeleton rows={5} /> : shown.length === 0 ? (
        <OwnerEmptyState icon={<BookUser className="w-6 h-6" />} title={rows.length === 0 ? 'No records yet' : 'Nothing matches'} description={rows.length === 0 ? 'Tap Check-in to register your first tenant.' : 'Try another search or filter.'} />
      ) : (
        <div className="space-y-3 stagger-list">
          {shown.map(r => {
            const miss = missingItems(r)
            const out = r.status === 'left'
            return (
              <button key={r.id} onClick={() => setOpen(r)} className="w-full flex items-center gap-3 rounded-3xl border border-owner-border bg-owner-surface p-4 text-left active:bg-owner-surface-hover">
                <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-extrabold', out ? 'bg-neutral-200 text-neutral-600' : 'bg-owner-primary/12 text-owner-primary')}>{String(r.name ?? '?').trim().split(/\s+/).map((w: string) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-owner-fg">{r.name}</span>
                  <span className="block truncate text-xs text-owner-muted">{r.room?.room_number ? `Room ${r.room.room_number}` : 'No room'} · {out ? `${formatDate(r.joining_date)} → ${r.leaving_date ? formatDate(r.leaving_date) : '—'}` : `in ${formatDate(r.joining_date)}`}{activeId === 'all' ? ` · ${propName(r.property_id)}` : ''}</span>
                  {miss.length > 0 && <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700"><AlertCircle className="h-3 w-3" /> Missing: {miss.join(', ')}</span>}
                </span>
                <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-bold', out ? 'bg-neutral-200 text-neutral-700' : r.status === 'leaving' ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800')}>{out ? 'Checked out' : r.status === 'leaving' ? 'Leaving' : 'Active'}</span>
                <ChevronRight className="h-4 w-4 text-owner-muted-subtle" />
              </button>
            )
          })}
        </div>
      )}

      {checkIn && <CheckInSheet properties={properties} initialPropertyId={pickProp} onClose={() => setCheckIn(false)} onDone={load} />}
      {open && <RecordSheet tenant={open} propertyName={propName(open.property_id)} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  )
}
