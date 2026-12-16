'use client'
import { useCallback, useEffect, useState } from 'react'
import { ClipboardCheck, ChevronRight, X, Loader2, Download } from 'lucide-react'
import { toast } from 'sonner'
import { getChecklist, acknowledge, CONDITIONS, type MoveInChecklist } from '@/lib/moveIn/api'
import MoveInPhotoStrip from './MoveInPhotoStrip'
import { generateMoveInPDF } from '@/lib/moveInPdf'
import { friendlyErrorMessage } from '@/lib/utils'

/** Tenant side: shows only once the owner has shared the checklist. Read-only + one-tap acknowledgement. */
export default function MoveInChecklistCard({ tenantId, tenantName, propertyName }: { tenantId: string; tenantName: string; propertyName: string }) {
  const [cl, setCl] = useState<MoveInChecklist | null>(null)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [remarks, setRemarks] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => { getChecklist(tenantId).then(setCl).catch(() => setCl(null)) }, [tenantId])
  useEffect(() => { load() }, [load])
  if (!cl || cl.status === 'draft') return null

  const acked = cl.status === 'acknowledged'
  async function submit() {
    setSaving(true)
    try {
      const clean = Object.fromEntries(Object.entries(remarks).filter(([, v]) => v.trim()))
      await acknowledge(cl!.id, note, clean)
      toast.success('Thank you — checklist acknowledged')
      setOpen(false); load()
    } catch (e) { toast.error(friendlyErrorMessage(e)) }
    setSaving(false)
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="w-full flex items-center gap-3 rounded-tenant-2xl border border-tenant-border bg-tenant-surface-elevated p-4 text-left active:scale-[0.99] transition">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-tenant-primary/15"><ClipboardCheck className="h-5 w-5 text-tenant-primary" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-tenant-fg">Move-in checklist</span>
          <span className="block text-xs text-tenant-muted">{acked ? 'Acknowledged ✓' : 'Please review your room items and acknowledge'}</span>
        </span>
        {!acked && <span className="rounded-full bg-tenant-primary px-2.5 py-1 text-[11px] font-bold text-white">Action needed</span>}
        <ChevronRight className="h-4 w-4 text-tenant-muted-subtle" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center">
          <div className="bg-tenant-surface-elevated w-full sm:max-w-lg max-h-[94vh] rounded-t-3xl sm:rounded-3xl flex flex-col">
            <div className="px-5 py-4 border-b border-tenant-border flex items-center justify-between shrink-0">
              <div><div className="text-base font-bold">Move-in checklist</div><div className="text-xs text-tenant-muted">{propertyName}{cl.room_label ? ` · ${cl.room_label}` : ''}</div></div>
              <button aria-label="Close" onClick={() => setOpen(false)}><X className="h-5 w-5 text-tenant-muted" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {!acked && <p className="text-xs text-tenant-muted">Check every item against your room. If something doesn&apos;t match, write what&apos;s different next to it, then acknowledge.</p>}
              {cl.owner_notes && <div className="rounded-xl bg-tenant-surface-hover p-3 text-sm"><b>Owner notes:</b> {cl.owner_notes}</div>}
              {cl.items.map(it => (
                <div key={it.id} className="rounded-2xl border border-tenant-border p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{it.name} <span className="font-normal text-tenant-muted">× {it.quantity}</span></span>
                    <span className="rounded-full bg-tenant-surface-hover px-2.5 py-1 text-[11px] font-bold">{CONDITIONS.find(c => c.value === it.condition)?.label}</span>
                  </div>
                  {it.notes && <p className="text-xs text-tenant-muted">{it.notes}</p>}
                  <MoveInPhotoStrip paths={it.photo_paths} />
                  {acked
                    ? cl.tenant_remarks?.[it.id] && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900"><b>Your remark:</b> {cl.tenant_remarks[it.id]}</p>
                    : <input value={remarks[it.id] ?? ''} onChange={e => setRemarks(r => ({ ...r, [it.id]: e.target.value }))} placeholder="Doesn't match? Write what's different" className="w-full h-10 rounded-xl border border-tenant-border px-3 text-sm" />}
                </div>
              ))}
              {acked
                ? cl.tenant_note && <div className="rounded-xl bg-tenant-surface-hover p-3 text-sm"><b>Your note:</b> {cl.tenant_note}</div>
                : <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Overall note (optional)" className="w-full rounded-2xl border border-tenant-border px-4 py-3 text-sm" />}
            </div>
            <div className="px-5 py-4 border-t border-tenant-border flex gap-2 shrink-0">
              <button onClick={() => generateMoveInPDF({ propertyName, tenantName, checklist: cl }).catch(e => toast.error(friendlyErrorMessage(e)))} className="h-11 px-4 rounded-2xl border border-tenant-border text-sm font-semibold flex items-center gap-2"><Download className="h-4 w-4" /> PDF</button>
              {!acked && <button onClick={submit} disabled={saving} className="h-11 flex-1 rounded-2xl bg-tenant-primary text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">{saving && <Loader2 className="h-4 w-4 animate-spin" />} I have checked — Acknowledge</button>}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
