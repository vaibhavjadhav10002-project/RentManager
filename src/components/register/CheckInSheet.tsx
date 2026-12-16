'use client'
import { useEffect, useMemo, useState } from 'react'
import { X, Loader2, Camera, FileUp, Copy, CheckCircle2 } from 'lucide-react'
import { toast } from 'sonner'
import { loadRooms, createCheckIn } from '@/lib/register/api'
import { ID_TYPES, type IdType } from '@/lib/register/consent'
import { friendlyErrorMessage, whatsappLink } from '@/lib/utils'
import ConsentBox from './ConsentBox'

const today = () => new Date().toISOString().slice(0, 10)
const field = 'w-full h-11 rounded-2xl border border-owner-border bg-owner-surface px-4 text-sm focus:border-owner-primary focus:outline-none'
const label = 'block text-xs font-semibold text-owner-muted mb-1'

function FilePick({ title, icon, file, onPick, capture, required }: { title: string; icon: React.ReactNode; file: File | null; onPick: (f: File | null) => void; capture?: 'user' | 'environment'; required?: boolean }) {
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => { if (file && file.type.startsWith('image/')) { const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u) } setPreview(null) }, [file])
  return (
    <label className="flex items-center gap-3 rounded-2xl border border-dashed border-owner-border-strong p-3 cursor-pointer active:bg-owner-surface-hover">
      {preview
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={preview} alt="" className="h-14 w-14 rounded-xl object-cover" />
        : <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-owner-primary/10 text-owner-primary">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-owner-fg">{title}{required && <span className="text-red-500"> *</span>}</span>
        <span className="block truncate text-xs text-owner-muted">{file ? file.name : 'Tap to take a photo or choose a file'}</span>
      </span>
      <input type="file" accept="image/*,application/pdf" capture={capture} className="hidden" onChange={e => { onPick(e.target.files?.[0] ?? null); e.target.value = '' }} />
    </label>
  )
}

export default function CheckInSheet({ properties, initialPropertyId, onClose, onDone }: { properties: { id: string; name: string }[]; initialPropertyId: string; onClose: () => void; onDone: () => void }) {
  const [propertyId, setPropertyId] = useState(initialPropertyId)
  const propertyName = properties.find(p => p.id === propertyId)?.name ?? 'PG'
  const [rooms, setRooms] = useState<any[]>([])
  const [f, setF] = useState({ name: '', phone: '', room_id: '', bed_label: '', joining_date: today(), monthly_rent: '', deposit_amount: '0', permanent_address: '', emergency_contact_name: '', emergency_contact: '', id_proof_type: 'aadhaar_masked' as IdType, id_number_last4: '', occupation: '' })
  const [photo, setPhoto] = useState<File | null>(null)
  const [idFront, setIdFront] = useState<File | null>(null)
  const [idBack, setIdBack] = useState<File | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [signedName, setSignedName] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ name: string; phone: string; password: string; partial?: string } | null>(null)
  const set = (k: keyof typeof f, v: string) => setF(s => ({ ...s, [k]: v }))

  useEffect(() => { setF(x => ({ ...x, room_id: '', monthly_rent: '' })); loadRooms(propertyId).then(setRooms).catch(() => setRooms([])) }, [propertyId])
  const room = useMemo(() => rooms.find(r => r.id === f.room_id), [rooms, f.room_id])
  useEffect(() => { if (room && !f.monthly_rent) set('monthly_rent', String(room.monthly_rent ?? '')) }, [room]) // eslint-disable-line react-hooks/exhaustive-deps

  function validate(): string | null {
    if (f.name.trim().length < 2) return 'Enter the tenant\'s full name'
    if (!/^[6-9]\d{9}$/.test(f.phone.replace(/\D/g, '').slice(-10))) return 'Enter a valid 10-digit mobile number'
    if (!f.room_id) return 'Select a room'
    if (!f.joining_date) return 'Select the check-in date'
    if (!(Number(f.monthly_rent) > 0)) return 'Enter the monthly rent'
    if (f.permanent_address.trim().length < 10) return 'Enter the permanent address'
    if (f.emergency_contact_name.trim().length < 2) return 'Enter the emergency contact name'
    if (!/^[6-9]\d{9}$/.test(f.emergency_contact.replace(/\D/g, '').slice(-10))) return 'Enter a valid emergency contact number'
    if (!agreed) return 'Tenant consent is required before documents are collected'
    if (signedName.trim().length < 2) return 'The tenant must type their name to accept'
    if (f.id_proof_type === 'aadhaar_masked' && !/^\d{4}$/.test(f.id_number_last4)) return 'For Aadhaar enter ONLY the last 4 digits'
    if (f.id_proof_type !== 'aadhaar_masked' && f.id_number_last4 && !/^[A-Za-z0-9]{3,6}$/.test(f.id_number_last4)) return 'Enter the last 3–6 characters of the ID number'
    if (!photo) return 'Add the tenant\'s photograph'
    if (!idFront) return 'Add the ID proof (front)'
    return null
  }

  async function submit() {
    const err = validate()
    if (err) { toast.error(err); return }
    setBusy(true)
    try {
      const res = await createCheckIn({
        propertyId, name: f.name, phone: f.phone, room_id: f.room_id, bed_label: f.bed_label, joining_date: f.joining_date,
        monthly_rent: Number(f.monthly_rent), deposit_amount: Number(f.deposit_amount) || 0, permanent_address: f.permanent_address,
        emergency_contact_name: f.emergency_contact_name, emergency_contact: f.emergency_contact, id_proof_type: f.id_proof_type,
        id_number_last4: f.id_number_last4, occupation: f.occupation, consentName: signedName, photo: photo!, idFront: idFront!, idBack,
      })
      setDone({ name: res.tenant.name, phone: res.tenant.phone, password: res.password })
      onDone()
    } catch (e: any) {
      if (e?.partial) { setDone({ name: f.name, phone: f.phone.replace(/\D/g, '').slice(-10), password: e.password, partial: e.message }); onDone() }
      else toast.error(friendlyErrorMessage(e))
    }
    setBusy(false)
  }

  if (done) {
    const msg = `Welcome to ${propertyName}, ${done.name}! You can log in to the Rentivo app with mobile ${done.phone} and password ${done.password} (please change it after login).`
    return (
      <Shell title="Checked in" onClose={onClose}>
        <div className="space-y-4 text-center py-2">
          <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
          <div className="text-lg font-bold text-owner-fg">{done.name} is checked in</div>
          {done.partial && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900 text-left">{done.partial}</p>}
          <div className="rounded-2xl bg-owner-surface-hover p-4 text-left text-sm space-y-1">
            <div className="text-[11px] font-bold uppercase text-owner-muted-subtle">App login for the tenant</div>
            <div>Mobile: <b>{done.phone}</b></div>
            <div>Temporary password: <b className="font-mono">{done.password}</b></div>
            <p className="text-[11px] text-owner-muted">Shown only now. Share it with the tenant.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => { navigator.clipboard.writeText(msg).then(() => toast.success('Copied')).catch(() => {}) }} className="h-11 flex-1 rounded-2xl border border-owner-border text-sm font-semibold flex items-center justify-center gap-2"><Copy className="h-4 w-4" /> Copy</button>
            <a href={whatsappLink(done.phone, msg)} target="_blank" rel="noreferrer" className="h-11 flex-1 rounded-2xl bg-green-600 text-white text-sm font-bold flex items-center justify-center">WhatsApp</a>
          </div>
          <button onClick={onClose} className="h-11 w-full rounded-2xl bg-owner-primary text-white text-sm font-bold">Done</button>
        </div>
      </Shell>
    )
  }

  return (
    <Shell title="New check-in" onClose={onClose}
      footer={<button onClick={submit} disabled={busy} className="h-12 w-full rounded-2xl bg-owner-primary text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Check in tenant</button>}>
      <div className="space-y-5">
        <Section title="1 · Tenant">
          {properties.length > 1 && (
            <div><label className={label}>Property *</label><select className={field} value={propertyId} onChange={e => setPropertyId(e.target.value)}>{properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          )}
          <div><label className={label}>Full name *</label><input className={field} value={f.name} onChange={e => set('name', e.target.value)} autoComplete="off" /></div>
          <div><label className={label}>Mobile number *</label><input className={field} inputMode="numeric" value={f.phone} onChange={e => set('phone', e.target.value)} placeholder="10-digit number" /></div>
          <div><label className={label}>Permanent address *</label><textarea className={`${field} h-auto py-3`} rows={2} value={f.permanent_address} onChange={e => set('permanent_address', e.target.value)} /></div>
          <div><label className={label}>Occupation / college / company</label><input className={field} value={f.occupation} onChange={e => set('occupation', e.target.value)} /></div>
        </Section>

        <Section title="2 · Emergency contact">
          <div><label className={label}>Name *</label><input className={field} value={f.emergency_contact_name} onChange={e => set('emergency_contact_name', e.target.value)} /></div>
          <div><label className={label}>Mobile *</label><input className={field} inputMode="numeric" value={f.emergency_contact} onChange={e => set('emergency_contact', e.target.value)} /></div>
        </Section>

        <Section title="3 · Room & check-in">
          <div>
            <label className={label}>Room *</label>
            <select className={field} value={f.room_id} onChange={e => { set('room_id', e.target.value); set('monthly_rent', '') }}>
              <option value="">Select room</option>
              {rooms.map(r => <option key={r.id} value={r.id}>Room {r.room_number} · {r.sharing_type} · ₹{r.monthly_rent}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={label}>Bed (A/B/C)</label><input className={field} value={f.bed_label} onChange={e => set('bed_label', e.target.value)} /></div>
            <div><label className={label}>Check-in date *</label><input type="date" className={field} value={f.joining_date} onChange={e => set('joining_date', e.target.value)} /></div>
            <div><label className={label}>Monthly rent (₹) *</label><input className={field} inputMode="numeric" value={f.monthly_rent} onChange={e => set('monthly_rent', e.target.value)} /></div>
            <div><label className={label}>Deposit (₹)</label><input className={field} inputMode="numeric" value={f.deposit_amount} onChange={e => set('deposit_amount', e.target.value)} /></div>
          </div>
        </Section>

        <Section title="4 · Consent">
          <ConsentBox propertyName={propertyName} tenantName={f.name} signedName={signedName} setSignedName={setSignedName} agreed={agreed} setAgreed={setAgreed} />
        </Section>

        <Section title="5 · Photo & ID proof" disabled={!agreed} hint={!agreed ? 'Unlocks after the tenant accepts the consent above.' : undefined}>
          <FilePick title="Tenant photograph" required icon={<Camera className="h-6 w-6" />} file={photo} onPick={setPhoto} capture="user" />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>ID type *</label>
              <select className={field} value={f.id_proof_type} onChange={e => set('id_proof_type', e.target.value)}>{ID_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
            </div>
            <div>
              <label className={label}>{f.id_proof_type === 'aadhaar_masked' ? 'Last 4 digits only' : 'Last 3–6 of ID no.'}</label>
              <input className={field} value={f.id_number_last4} maxLength={f.id_proof_type === 'aadhaar_masked' ? 4 : 6} inputMode={f.id_proof_type === 'aadhaar_masked' ? 'numeric' : 'text'} onChange={e => set('id_number_last4', e.target.value.toUpperCase())} />
            </div>
          </div>
          {f.id_proof_type === 'aadhaar_masked' && <p className="text-[11px] text-owner-muted">Ask for a <b>masked</b> Aadhaar (first 8 digits hidden — available in the mAadhaar app / UIDAI site). Never type the full number; only the last 4 digits are kept.</p>}
          <FilePick title="ID proof — front" required icon={<FileUp className="h-6 w-6" />} file={idFront} onPick={setIdFront} capture="environment" />
          <FilePick title="ID proof — back (optional)" icon={<FileUp className="h-6 w-6" />} file={idBack} onPick={setIdBack} capture="environment" />
        </Section>
        <p className="text-[11px] text-owner-muted-subtle">Documents are stored in a private vault (not public links) and visible only to you. This register is a record-keeping tool, not a police verification certificate.</p>
      </div>
    </Shell>
  )
}

function Section({ title, children, disabled, hint }: { title: string; children: React.ReactNode; disabled?: boolean; hint?: string }) {
  return (
    <section className={disabled ? 'opacity-50 pointer-events-none' : ''}>
      <h3 className="mb-2 text-sm font-extrabold text-owner-fg">{title}</h3>
      {hint && <p className="mb-2 text-[11px] text-amber-700">{hint}</p>}
      <div className="space-y-3">{children}</div>
    </section>
  )
}

export function Shell({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center">
      <div className="bg-owner-surface-elevated w-full sm:max-w-xl max-h-[95vh] rounded-t-3xl sm:rounded-3xl flex flex-col">
        <div className="px-5 py-4 border-b border-owner-border flex items-center justify-between shrink-0">
          <h2 className="text-lg font-extrabold text-owner-fg">{title}</h2>
          <button aria-label="Close" onClick={onClose}><X className="h-5 w-5 text-owner-muted" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="px-5 py-4 border-t border-owner-border shrink-0">{footer}</div>}
      </div>
    </div>
  )
}
