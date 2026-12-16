'use client'
import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, ClipboardCheck, Plus, Trash2, Camera, Send, Download, RotateCcw, X, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useProperty } from '@/components/shared/PropertyContext'
import { getTenants } from '@/lib/supabase/queries'
import { friendlyErrorMessage, cn } from '@/lib/utils'
import { OwnerEmptyState } from '@/components/owner/ui'
import { OwnerListSkeleton } from '@/components/shared/Skeleton'
import MoveInPhotoStrip from '@/components/shared/MoveInPhotoStrip'
import { generateMoveInPDF } from '@/lib/moveInPdf'
import {
  getChecklist, getChecklistStatuses, createChecklist, addItem, updateItem, deleteItem, updateChecklist,
  shareChecklist, reopenChecklist, uploadItemPhoto, removePhoto, COMMON_ITEMS, CONDITIONS,
  type MoveInChecklist, type MoveInItem, type ItemCondition,
} from '@/lib/moveIn/api'

const STATUS_STYLE: Record<string, string> = {
  none: 'bg-owner-surface-hover text-owner-muted', draft: 'bg-amber-100 text-amber-800',
  shared: 'bg-blue-100 text-blue-800', acknowledged: 'bg-green-100 text-green-800',
}
const STATUS_LABEL: Record<string, string> = { none: 'Not started', draft: 'Draft', shared: 'Sent to tenant', acknowledged: 'Acknowledged' }

export default function MoveInPage() {
  const { activeId, properties, active } = useProperty()
  const [tenants, setTenants] = useState<any[]>([])
  const [statuses, setStatuses] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [openTenant, setOpenTenant] = useState<any | null>(null)

  const load = useCallback(async () => {
    const ids = activeId === 'all' ? properties.map(p => p.id) : [activeId]
    if (!ids.length || ids.some(i => !i)) { setTenants([]); setLoading(false); return }
    try {
      const [t, s] = await Promise.all([
        Promise.all(ids.map(id => getTenants(id))).then(r => r.flat()),
        Promise.all(ids.map(id => getChecklistStatuses(id))).then(r => Object.assign({}, ...r)),
      ])
      setTenants(t.filter((x: any) => x.status === 'active'))
      setStatuses(s)
    } catch (e) { toast.error(friendlyErrorMessage(e)) }
    setLoading(false)
  }, [activeId, properties])
  useEffect(() => { setLoading(true); load() }, [load])

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-[26px] sm:text-2xl font-extrabold tracking-tight text-owner-fg">Move-in checklist</h1>
        <p className="text-sm text-owner-muted mt-1">Record the room&apos;s items, their condition and photos when a tenant joins. The tenant reviews and acknowledges it — no disputes at move-out.</p>
      </div>
      {loading ? <OwnerListSkeleton rows={4} /> : tenants.length === 0 ? (
        <OwnerEmptyState icon={<ClipboardCheck className="w-6 h-6" />} title="No active tenants" description="Add tenants first, then create their move-in checklist." />
      ) : (
        <div className="space-y-3 stagger-list">
          {tenants.map(t => {
            const st = statuses[t.id] ?? 'none'
            return (
              <button key={t.id} onClick={() => setOpenTenant(t)} className="w-full flex items-center gap-3 rounded-3xl border border-owner-border bg-owner-surface p-4 text-left active:bg-owner-surface-hover">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-owner-primary/12"><ClipboardCheck className="h-5 w-5 text-owner-primary" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-owner-fg">{t.name}</span>
                  <span className="block truncate text-xs text-owner-muted">Room {t.room?.room_number ?? '—'}{activeId === 'all' ? ` · ${properties.find(p => p.id === t.property_id)?.name ?? ''}` : ''}</span>
                </span>
                <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-bold', STATUS_STYLE[st])}>{STATUS_LABEL[st]}</span>
                <ChevronRight className="h-4 w-4 text-owner-muted-subtle" />
              </button>
            )
          })}
        </div>
      )}
      {openTenant && <Editor tenant={openTenant} propertyName={properties.find(p => p.id === openTenant.property_id)?.name ?? active?.name ?? 'PG'} onClose={() => { setOpenTenant(null); load() }} />}
    </div>
  )
}

function Editor({ tenant, propertyName, onClose }: { tenant: any; propertyName: string; onClose: () => void }) {
  const [cl, setCl] = useState<MoveInChecklist | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [newName, setNewName] = useState('')

  useEffect(() => { getChecklist(tenant.id).then(c => { setCl(c); setLoading(false) }).catch(e => { toast.error(friendlyErrorMessage(e)); setLoading(false) }) }, [tenant.id])
  const locked = cl?.status === 'acknowledged'
  const fail = (e: any) => toast.error(friendlyErrorMessage(e))

  async function start(withCommon: boolean) {
    setBusy('start')
    try { setCl(await createChecklist({ tenantId: tenant.id, propertyId: tenant.property_id, roomLabel: tenant.room?.room_number ? `Room ${tenant.room.room_number}` : null, presetItems: withCommon ? COMMON_ITEMS : [] })) } catch (e) { fail(e) }
    setBusy(null)
  }
  const setItem = (id: string, patch: Partial<MoveInItem>) => setCl(c => c && ({ ...c, items: c.items.map(i => i.id === id ? { ...i, ...patch } : i) }))
  async function save(id: string, patch: Partial<MoveInItem>) { try { await updateItem(id, patch) } catch (e) { fail(e) } }

  async function add(name: string) {
    if (!cl || !name.trim()) return
    try { const it = await addItem(cl.id, name.trim(), cl.items.length); setCl({ ...cl, items: [...cl.items, it] }); setNewName('') } catch (e) { fail(e) }
  }
  async function remove(it: MoveInItem) {
    if (!cl || !confirm(`Remove "${it.name}"?`)) return
    try { await deleteItem(it.id, it.photo_paths); setCl({ ...cl, items: cl.items.filter(i => i.id !== it.id) }) } catch (e) { fail(e) }
  }
  async function addPhotos(it: MoveInItem, files: FileList | null) {
    if (!cl || !files?.length) return
    setBusy(`photo-${it.id}`)
    try {
      const paths: string[] = []
      for (const f of Array.from(files).slice(0, 4)) {
        if (!f.type.startsWith('image/')) continue
        paths.push(await uploadItemPhoto(cl.property_id, cl.tenant_id, cl.id, f))
      }
      const photo_paths = [...it.photo_paths, ...paths]
      await updateItem(it.id, { photo_paths }); setItem(it.id, { photo_paths })
    } catch (e) { fail(e) }
    setBusy(null)
  }
  async function dropPhoto(it: MoveInItem, path: string) {
    const photo_paths = it.photo_paths.filter(p => p !== path)
    try { await updateItem(it.id, { photo_paths }); setItem(it.id, { photo_paths }); await removePhoto(path) } catch (e) { fail(e) }
  }
  async function share() {
    if (!cl) return
    if (cl.items.length === 0) { toast.error('Add at least one item first'); return }
    setBusy('share')
    try {
      await shareChecklist(cl.id)
      setCl({ ...cl, status: 'shared', acknowledged_at: null, tenant_note: null, tenant_remarks: {} })
      if (tenant.auth_user_id) {
        fetch('/api/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_ids: [tenant.auth_user_id], title: 'Move-in checklist ready', body: 'Please review your room inventory and acknowledge it.', url: '/portal' }) }).catch(() => {})
      }
      toast.success('Sent to tenant for acknowledgement')
    } catch (e) { fail(e) }
    setBusy(null)
  }
  async function reopen() {
    if (!cl || !confirm('Reopen for editing? The tenant\'s acknowledgement will be cleared and they will need to acknowledge again.')) return
    setBusy('reopen')
    try { await reopenChecklist(cl.id); setCl({ ...cl, status: 'draft', acknowledged_at: null, tenant_note: null, tenant_remarks: {} }) } catch (e) { fail(e) }
    setBusy(null)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center">
      <div className="bg-owner-surface-elevated w-full sm:max-w-2xl max-h-[94vh] rounded-t-3xl sm:rounded-3xl flex flex-col">
        <div className="px-5 py-4 border-b border-owner-border flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wide text-owner-muted-subtle">Move-in checklist</div>
            <div className="font-bold text-owner-fg truncate">{tenant.name} <span className="font-normal text-owner-muted text-xs">· {propertyName}{tenant.room?.room_number ? ` · Room ${tenant.room.room_number}` : ''}</span></div>
          </div>
          <button aria-label="Close" onClick={onClose}><X className="h-5 w-5 text-owner-muted" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? <OwnerListSkeleton rows={3} /> : !cl ? (
            <div className="text-center space-y-3 py-6">
              <ClipboardCheck className="mx-auto h-10 w-10 text-owner-primary" />
              <p className="text-sm text-owner-muted">No checklist yet for this tenant.</p>
              <button onClick={() => start(true)} disabled={!!busy} className="w-full h-11 rounded-2xl bg-owner-primary text-white text-sm font-bold disabled:opacity-60">Start with common room items</button>
              <button onClick={() => start(false)} disabled={!!busy} className="w-full h-11 rounded-2xl border border-owner-border text-sm font-semibold text-owner-fg">Start empty</button>
            </div>
          ) : (
            <>
              <div className={cn('rounded-2xl px-4 py-3 text-sm', STATUS_STYLE[cl.status])}>
                {cl.status === 'draft' && 'Draft — only you can see this. Add items and photos, then send it to the tenant.'}
                {cl.status === 'shared' && 'Sent to the tenant. Waiting for them to review and acknowledge.'}
                {cl.status === 'acknowledged' && `Acknowledged by the tenant${cl.acknowledged_at ? ' on ' + new Date(cl.acknowledged_at).toLocaleDateString('en-IN') : ''}. This is now a locked record.`}
              </div>
              {cl.tenant_note && <div className="rounded-2xl bg-owner-surface-hover px-4 py-3 text-sm"><b>Tenant note:</b> {cl.tenant_note}</div>}

              {cl.items.map(it => (
                <div key={it.id} className="rounded-2xl border border-owner-border p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input value={it.name} disabled={locked} onChange={e => setItem(it.id, { name: e.target.value })} onBlur={() => save(it.id, { name: it.name })}
                      className="flex-1 min-w-0 bg-transparent text-sm font-bold text-owner-fg border-b border-transparent focus:border-owner-primary focus:outline-none" />
                    {!locked && <button aria-label="Delete item" onClick={() => remove(it)}><Trash2 className="h-4 w-4 text-owner-danger" /></button>}
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="number" min={0} value={it.quantity} disabled={locked} onChange={e => setItem(it.id, { quantity: Math.max(0, parseInt(e.target.value || '0', 10)) })} onBlur={() => save(it.id, { quantity: it.quantity })}
                      className="h-10 w-16 rounded-xl border border-owner-border bg-owner-surface px-2 text-sm text-center" aria-label="Quantity" />
                    <select value={it.condition} disabled={locked} onChange={e => { const condition = e.target.value as ItemCondition; setItem(it.id, { condition }); save(it.id, { condition }) }}
                      className="h-10 flex-1 rounded-xl border border-owner-border bg-owner-surface px-2 text-sm">
                      {CONDITIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                    {!locked && (
                      <label className="h-10 px-3 rounded-xl border border-owner-border flex items-center gap-1.5 text-xs font-semibold text-owner-primary cursor-pointer">
                        {busy === `photo-${it.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} Photo
                        <input type="file" accept="image/*" multiple className="hidden" onChange={e => { addPhotos(it, e.target.files); e.target.value = '' }} />
                      </label>
                    )}
                  </div>
                  <input value={it.notes ?? ''} placeholder="Notes (scratches, stains, working condition…)" disabled={locked} onChange={e => setItem(it.id, { notes: e.target.value })} onBlur={() => save(it.id, { notes: it.notes })}
                    className="w-full h-10 rounded-xl border border-owner-border bg-owner-surface px-3 text-sm" />
                  <MoveInPhotoStrip paths={it.photo_paths} onRemove={locked ? undefined : p => dropPhoto(it, p)} />
                  {cl.tenant_remarks?.[it.id] && <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900"><b>Tenant says:</b> {cl.tenant_remarks[it.id]}</div>}
                </div>
              ))}

              {!locked && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add(newName)} placeholder="Add an item (e.g. Bedsheet)" className="flex-1 h-11 rounded-2xl border border-owner-border bg-owner-surface px-4 text-sm" />
                    <button onClick={() => add(newName)} className="h-11 w-11 rounded-2xl bg-owner-primary text-white flex items-center justify-center"><Plus className="h-5 w-5" /></button>
                  </div>
                  <textarea defaultValue={cl.owner_notes ?? ''} onBlur={e => updateChecklist(cl.id, { owner_notes: e.target.value }).catch(fail)} placeholder="Overall notes (optional)" rows={2} className="w-full rounded-2xl border border-owner-border bg-owner-surface px-4 py-3 text-sm" />
                </div>
              )}
            </>
          )}
        </div>

        {cl && (
          <div className="px-5 py-4 border-t border-owner-border flex flex-wrap gap-2 shrink-0">
            <button onClick={() => generateMoveInPDF({ propertyName, tenantName: tenant.name, checklist: cl }).catch(fail)} className="h-11 px-4 rounded-2xl border border-owner-border text-sm font-semibold flex items-center gap-2"><Download className="h-4 w-4" /> PDF</button>
            {cl.status !== 'draft' && <button onClick={reopen} disabled={!!busy} className="h-11 px-4 rounded-2xl border border-owner-border text-sm font-semibold flex items-center gap-2"><RotateCcw className="h-4 w-4" /> Reopen</button>}
            {cl.status === 'draft' && <button onClick={share} disabled={!!busy} className="h-11 flex-1 rounded-2xl bg-owner-primary text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">{busy === 'share' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send to tenant</button>}
          </div>
        )}
      </div>
    </div>
  )
}
