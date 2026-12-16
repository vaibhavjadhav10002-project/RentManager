'use client'
import { useCallback, useEffect, useState } from 'react'
import { Loader2, Download, LogOut, Trash2, Camera, FileUp, ShieldCheck, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { formatDate, friendlyErrorMessage, cn } from '@/lib/utils'
import { getRecordDetail, saveDetails, recordConsent, uploadDoc, removeDoc, removeAllDocs, checkOutTenant, logEvent, type RegisterRow, type Stay, type RegisterEvent, type DocKind } from '@/lib/register/api'
import { ID_TYPES, idTypeLabel, maskId, type IdType } from '@/lib/register/consent'
import { generateTenantRecordPDF } from '@/lib/register/pdf'
import SecureImage from './SecureImage'
import ConsentBox from './ConsentBox'
import { Shell } from './CheckInSheet'

const field = 'w-full h-11 rounded-2xl border border-owner-border bg-owner-surface px-4 text-sm focus:border-owner-primary focus:outline-none disabled:opacity-60'
const lbl = 'block text-xs font-semibold text-owner-muted mb-1'
const EVENT_LABEL: Record<string, string> = { check_in: 'Checked in', check_out: 'Checked out', room_change: 'Room changed', details_updated: 'Details updated', consent_recorded: 'Consent recorded', document_added: 'Document added', document_removed: 'Document removed', record_downloaded: 'Record downloaded' }

export default function RecordSheet({ tenant, propertyName, onClose, onChanged }: { tenant: any; propertyName: string; onClose: () => void; onChanged: () => void }) {
  const [t, setT] = useState<any>(tenant)
  const [reg, setReg] = useState<RegisterRow | null>(null)
  const [stays, setStays] = useState<Stay[]>([])
  const [events, setEvents] = useState<RegisterEvent[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [form, setForm] = useState({ name: tenant.name ?? '', permanent_address: tenant.permanent_address ?? '', emergency_contact_name: tenant.emergency_contact_name ?? '', emergency_contact: tenant.emergency_contact ?? '', date_of_birth: tenant.date_of_birth ?? '', occupation: '', organisation: '', id_proof_type: 'aadhaar_masked' as IdType, id_number_last4: '' })
  const [agreed, setAgreed] = useState(false)
  const [signedName, setSignedName] = useState('')
  const [coOpen, setCoOpen] = useState(false)
  const [coDate, setCoDate] = useState(new Date().toISOString().slice(0, 10))
  const [coReason, setCoReason] = useState('')
  const [includeId, setIncludeId] = useState(false)
  const [bump, setBump] = useState(0)

  const checkedOut = t.status === 'left'
  const fail = (e: any) => toast.error(friendlyErrorMessage(e))

  const load = useCallback(async () => {
    try {
      const d = await getRecordDetail(tenant.id)
      setReg(d.register); setStays(d.stays); setEvents(d.events); setPayments(d.payments)
      if (d.register) setForm(f => ({ ...f, occupation: d.register!.occupation ?? '', organisation: d.register!.organisation ?? '', id_proof_type: (d.register!.id_proof_type ?? 'aadhaar_masked') as IdType, id_number_last4: d.register!.id_number_last4 ?? '' }))
    } catch (e) { fail(e) }
    setLoading(false)
  }, [tenant.id])
  useEffect(() => { load() }, [load])

  async function save() {
    if (form.name.trim().length < 2) { toast.error('Enter the name'); return }
    if (form.id_proof_type === 'aadhaar_masked' && form.id_number_last4 && !/^\d{4}$/.test(form.id_number_last4)) { toast.error('For Aadhaar keep ONLY the last 4 digits'); return }
    setBusy('save')
    try {
      const tenantPatch = { name: form.name.trim(), permanent_address: form.permanent_address.trim() || null, emergency_contact_name: form.emergency_contact_name.trim() || null, emergency_contact: form.emergency_contact.replace(/\D/g, '').slice(-10) || null, date_of_birth: form.date_of_birth || null }
      const registerPatch = { occupation: form.occupation.trim() || null, organisation: form.organisation.trim() || null, id_proof_type: form.id_proof_type, id_number_last4: form.id_number_last4 || null }
      await saveDetails(t, tenantPatch, registerPatch)
      setT({ ...t, ...tenantPatch })
      toast.success('Record updated'); onChanged(); load()
    } catch (e) { fail(e) }
    setBusy(null)
  }

  async function giveConsent() {
    if (!agreed || signedName.trim().length < 2) { toast.error('Tick the consent and type the tenant\'s name'); return }
    setBusy('consent')
    try { await recordConsent(t.id, t.property_id, signedName); toast.success('Consent recorded'); onChanged(); load() } catch (e) { fail(e) }
    setBusy(null)
  }

  async function addDoc(kind: DocKind, file: File | null | undefined) {
    if (!file) return
    setBusy(`doc-${kind}`)
    try {
      const prev = kind === 'photo' ? reg?.photo_path : kind === 'id_front' ? reg?.id_proof_front_path : reg?.id_proof_back_path
      await uploadDoc(t.property_id, t.id, kind, file, prev)
      toast.success('Saved'); onChanged(); await load(); setBump(b => b + 1)
    } catch (e) { fail(e) }
    setBusy(null)
  }
  async function dropDoc(kind: DocKind, path: string) {
    if (!confirm('Delete this document permanently?')) return
    setBusy(`doc-${kind}`)
    try { await removeDoc(t.property_id, t.id, kind, path); onChanged(); await load(); setBump(b => b + 1) } catch (e) { fail(e) }
    setBusy(null)
  }
  async function dropAll() {
    if (!reg || !confirm('Delete the photo and ALL ID documents of this tenant permanently? Details and history stay.')) return
    setBusy('dropall')
    try { await removeAllDocs(t.property_id, t.id, reg); toast.success('Documents deleted'); onChanged(); await load(); setBump(b => b + 1) } catch (e) { fail(e) }
    setBusy(null)
  }
  async function checkOut() {
    setBusy('checkout')
    try {
      await checkOutTenant(t, coDate, coReason.trim())
      setT({ ...t, status: 'left', leaving_date: coDate }); setCoOpen(false)
      toast.success('Tenant checked out — record kept in history'); onChanged(); load()
    } catch (e) { fail(e) }
    setBusy(null)
  }
  async function pdf() {
    setBusy('pdf')
    try {
      await generateTenantRecordPDF({ propertyName, tenant: t, register: reg, stays, events, payments, includeIdImages: includeId })
      logEvent(t.id, t.property_id, 'record_downloaded', { with_id_images: includeId }).catch(() => {})
    } catch (e) { fail(e) }
    setBusy(null)
  }

  const DocTile = ({ kind, title, path, icon, capture }: { kind: DocKind; title: string; path: string | null | undefined; icon: React.ReactNode; capture: 'user' | 'environment' }) => (
    <div className="rounded-2xl border border-owner-border p-3 space-y-2">
      <div className="text-xs font-bold text-owner-fg">{title}</div>
      {path ? <SecureImage key={`${path}-${bump}`} path={path} alt={title} className="h-28 w-full" /> : <div className="h-20 rounded-xl bg-owner-surface-hover flex items-center justify-center text-owner-muted-subtle">{icon}</div>}
      <div className="flex gap-2">
        <label className={cn('flex-1 h-9 rounded-xl border border-owner-border flex items-center justify-center gap-1 text-xs font-semibold text-owner-primary', reg?.consent_given ? 'cursor-pointer' : 'opacity-40 pointer-events-none')}>
          {busy === `doc-${kind}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}{path ? 'Replace' : 'Add'}
          <input type="file" accept="image/*,application/pdf" capture={capture} className="hidden" onChange={e => { addDoc(kind, e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {path && <button onClick={() => dropDoc(kind, path)} className="h-9 w-9 rounded-xl border border-owner-border flex items-center justify-center"><Trash2 className="h-4 w-4 text-owner-danger" /></button>}
      </div>
    </div>
  )

  return (
    <Shell title={t.name} onClose={onClose}
      footer={
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-[11px] text-owner-muted"><input type="checkbox" checked={includeId} onChange={e => setIncludeId(e.target.checked)} className="accent-owner-primary" /> Include ID images in the PDF (sensitive — share carefully)</label>
          <div className="flex gap-2">
            <button onClick={pdf} disabled={!!busy || loading} className="h-11 flex-1 rounded-2xl border border-owner-border text-sm font-semibold flex items-center justify-center gap-2">{busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download PDF</button>
            <button onClick={save} disabled={!!busy} className="h-11 flex-1 rounded-2xl bg-owner-primary text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">{busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" />} Save changes</button>
          </div>
        </div>
      }>
      {loading ? <div className="py-10 text-center text-owner-muted"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div> : (
        <div className="space-y-6">
          {/* Summary */}
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('rounded-full px-3 py-1 text-xs font-bold', checkedOut ? 'bg-neutral-200 text-neutral-700' : t.status === 'leaving' ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800')}>{checkedOut ? 'Checked out' : t.status === 'leaving' ? 'Active · serving notice' : 'Active'}</span>
            <span className="text-xs text-owner-muted">{t.room?.room_number ? `Room ${t.room.room_number}` : 'No room'}{t.bed_label ? ` · ${t.bed_label}` : ''} · checked in {formatDate(t.joining_date)}{checkedOut && t.leaving_date ? ` · out ${formatDate(t.leaving_date)}` : ''}</span>
          </div>

          {/* Details */}
          <section className="space-y-3">
            <h3 className="text-sm font-extrabold text-owner-fg">Details</h3>
            <div><label className={lbl}>Full name</label><input className={field} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
            <div><label className={lbl}>Mobile (change it from the Tenants page — it is the login)</label><input className={field} value={t.phone} disabled /></div>
            <div><label className={lbl}>Date of birth</label><input type="date" className={field} value={form.date_of_birth ?? ''} onChange={e => setForm(f => ({ ...f, date_of_birth: e.target.value }))} /></div>
            <div><label className={lbl}>Permanent address</label><textarea rows={2} className={`${field} h-auto py-3`} value={form.permanent_address} onChange={e => setForm(f => ({ ...f, permanent_address: e.target.value }))} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lbl}>Emergency contact name</label><input className={field} value={form.emergency_contact_name} onChange={e => setForm(f => ({ ...f, emergency_contact_name: e.target.value }))} /></div>
              <div><label className={lbl}>Emergency mobile</label><input className={field} inputMode="numeric" value={form.emergency_contact} onChange={e => setForm(f => ({ ...f, emergency_contact: e.target.value }))} /></div>
              <div><label className={lbl}>Occupation</label><input className={field} value={form.occupation} onChange={e => setForm(f => ({ ...f, occupation: e.target.value }))} /></div>
              <div><label className={lbl}>College / company</label><input className={field} value={form.organisation} onChange={e => setForm(f => ({ ...f, organisation: e.target.value }))} /></div>
            </div>
          </section>

          {/* Consent + documents */}
          <section className="space-y-3">
            <h3 className="text-sm font-extrabold text-owner-fg flex items-center gap-2">Identity & documents {reg?.consent_given ? <ShieldCheck className="h-4 w-4 text-green-600" /> : <ShieldAlert className="h-4 w-4 text-amber-600" />}</h3>
            {reg?.consent_given ? (
              <p className="rounded-xl bg-green-50 px-3 py-2 text-xs text-green-800">Consent recorded on {formatDate(reg.consent_at!)} (typed name: {reg.consent_signed_name}, policy {reg.consent_version}).</p>
            ) : (
              <div className="space-y-3">
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">No consent on record. Documents can be added only after the tenant consents.</p>
                <ConsentBox propertyName={propertyName} tenantName={form.name} signedName={signedName} setSignedName={setSignedName} agreed={agreed} setAgreed={setAgreed} />
                <button onClick={giveConsent} disabled={!!busy} className="h-11 w-full rounded-2xl bg-owner-primary text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">{busy === 'consent' && <Loader2 className="h-4 w-4 animate-spin" />} Record consent</button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={lbl}>ID type</label>
                <select className={field} value={form.id_proof_type} onChange={e => setForm(f => ({ ...f, id_proof_type: e.target.value as IdType }))}>{ID_TYPES.map(x => <option key={x.value} value={x.value}>{x.label}</option>)}</select>
              </div>
              <div>
                <label className={lbl}>{form.id_proof_type === 'aadhaar_masked' ? 'Last 4 digits' : 'Last 3–6 chars'} <span className="text-owner-muted-subtle">({maskId(form.id_proof_type, form.id_number_last4)})</span></label>
                <input className={field} value={form.id_number_last4} maxLength={form.id_proof_type === 'aadhaar_masked' ? 4 : 6} onChange={e => setForm(f => ({ ...f, id_number_last4: e.target.value.toUpperCase() }))} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <DocTile kind="photo" title="Photo" path={reg?.photo_path} icon={<Camera className="h-6 w-6" />} capture="user" />
              <DocTile kind="id_front" title="ID front" path={reg?.id_proof_front_path} icon={<FileUp className="h-6 w-6" />} capture="environment" />
              <DocTile kind="id_back" title="ID back" path={reg?.id_proof_back_path} icon={<FileUp className="h-6 w-6" />} capture="environment" />
            </div>
            {reg && (reg.photo_path || reg.id_proof_front_path || reg.id_proof_back_path) && (
              <button onClick={dropAll} disabled={!!busy} className="text-xs font-semibold text-owner-danger flex items-center gap-1"><Trash2 className="h-3.5 w-3.5" /> Delete all documents (e.g. on tenant&apos;s request)</button>
            )}
            <p className="text-[11px] text-owner-muted-subtle">Documents are private — opened with short-lived secure links only. Aadhaar: keep only the masked copy.</p>
          </section>

          {/* History */}
          <section className="space-y-3">
            <h3 className="text-sm font-extrabold text-owner-fg">Stay history</h3>
            {stays.length === 0 ? <p className="text-xs text-owner-muted">No stays recorded.</p> : stays.map(s => (
              <div key={s.id} className="flex items-start gap-3 rounded-2xl border border-owner-border p-3">
                <span className={cn('mt-1 h-2.5 w-2.5 rounded-full shrink-0', s.status === 'active' ? 'bg-green-500' : 'bg-neutral-400')} />
                <div className="text-sm">
                  <div className="font-semibold text-owner-fg">{formatDate(s.check_in_date)} → {s.check_out_date ? formatDate(s.check_out_date) : 'Present'}</div>
                  <div className="text-xs text-owner-muted">{s.room_label ? `Room ${s.room_label}` : 'Room —'}{s.bed_label ? ` · ${s.bed_label}` : ''}{s.expected_check_out && !s.check_out_date ? ` · leaving ${formatDate(s.expected_check_out)}` : ''}{s.check_out_reason ? ` · ${s.check_out_reason}` : ''}</div>
                </div>
              </div>
            ))}
            {events.length > 0 && (
              <details className="rounded-2xl border border-owner-border p-3">
                <summary className="cursor-pointer text-xs font-semibold text-owner-fg">Activity log ({events.length})</summary>
                <ul className="mt-2 space-y-1.5">
                  {events.map(e => <li key={e.id} className="text-xs text-owner-muted"><b className="text-owner-fg">{EVENT_LABEL[e.event_type] ?? e.event_type}</b> · {new Date(e.created_at).toLocaleString('en-IN')}</li>)}
                </ul>
              </details>
            )}
          </section>

          {/* Check-out */}
          {!checkedOut && (
            <section>
              {!coOpen ? (
                <button onClick={() => setCoOpen(true)} className="h-11 w-full rounded-2xl border border-owner-danger/40 text-owner-danger text-sm font-bold flex items-center justify-center gap-2"><LogOut className="h-4 w-4" /> Check out tenant</button>
              ) : (
                <div className="rounded-2xl border border-owner-danger/40 p-4 space-y-3">
                  <div className="text-sm font-bold text-owner-fg">Check out {t.name}</div>
                  {Number(t.deposit_paid) - Number(t.deposit_refunded) > 0 && <p className="rounded-xl bg-amber-50 p-2.5 text-xs text-amber-900">Deposit not yet refunded: ₹{Number(t.deposit_paid) - Number(t.deposit_refunded)}. Settle it from the Tenants page / move-out flow.</p>}
                  <div><label className={lbl}>Check-out date</label><input type="date" className={field} value={coDate} onChange={e => setCoDate(e.target.value)} /></div>
                  <div><label className={lbl}>Reason / note (optional)</label><input className={field} value={coReason} onChange={e => setCoReason(e.target.value)} placeholder="e.g. course completed, job change" /></div>
                  <div className="flex gap-2">
                    <button onClick={() => setCoOpen(false)} className="h-11 flex-1 rounded-2xl border border-owner-border text-sm font-semibold">Cancel</button>
                    <button onClick={checkOut} disabled={!!busy} className="h-11 flex-1 rounded-2xl bg-owner-danger text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">{busy === 'checkout' && <Loader2 className="h-4 w-4 animate-spin" />} Confirm</button>
                  </div>
                </div>
              )}
            </section>
          )}
          <p className="text-[11px] text-owner-muted-subtle">Digital record-keeping only — this is not an official police verification certificate.</p>
        </div>
      )}
    </Shell>
  )
}
