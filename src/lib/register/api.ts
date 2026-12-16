import { createClient } from '@/lib/supabase/client'
import { addTenantByOwner, updateTenant, getRooms } from '@/lib/supabase/queries'
import { compressImage } from '@/lib/image'
import { CONSENT_VERSION, type IdType } from './consent'

const BUCKET = 'tenant-register-docs'
const sb = () => createClient()

export type DocKind = 'photo' | 'id_front' | 'id_back'
const COLUMN: Record<DocKind, string> = { photo: 'photo_path', id_front: 'id_proof_front_path', id_back: 'id_proof_back_path' }

export interface RegisterRow {
  tenant_id: string; property_id: string
  id_proof_type: IdType | null; id_number_last4: string | null
  id_proof_front_path: string | null; id_proof_back_path: string | null; photo_path: string | null
  occupation: string | null; organisation: string | null
  consent_given: boolean; consent_at: string | null; consent_version: string | null; consent_method: string | null; consent_signed_name: string | null
}
export interface Stay { id: string; tenant_id: string; room_label: string | null; bed_label: string | null; check_in_date: string; expected_check_out: string | null; check_out_date: string | null; check_out_reason: string | null; status: 'active' | 'checked_out' }
export interface RegisterEvent { id: string; event_type: string; details: Record<string, any>; created_at: string }

/** Everything the register list needs, for the given properties. */
export async function getRegisterList(propertyIds: string[]) {
  if (!propertyIds.length) return []
  const { data, error } = await sb()
    .from('tenants')
    .select('*, room:rooms(room_number), register:tenant_register(*), stays:tenant_stays(*)')
    .in('property_id', propertyIds)
    .in('status', ['active', 'leaving', 'left'])
    .order('name')
  if (error) throw error
  return (data ?? []).map((t: any) => ({ ...t, register: Array.isArray(t.register) ? t.register[0] ?? null : t.register ?? null }))
}

export async function getRecordDetail(tenantId: string) {
  const [{ data: events }, { data: stays }, { data: register }, { data: payments }] = await Promise.all([
    sb().from('tenant_register_events').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(50),
    sb().from('tenant_stays').select('*').eq('tenant_id', tenantId).order('check_in_date', { ascending: false }),
    sb().from('tenant_register').select('*').eq('tenant_id', tenantId).maybeSingle(),
    sb().from('payments').select('type, for_month, amount_received, method, payment_date, approval_status').eq('tenant_id', tenantId).order('payment_date', { ascending: false }),
  ])
  return { events: (events ?? []) as RegisterEvent[], stays: (stays ?? []) as Stay[], register: (register ?? null) as RegisterRow | null, payments: payments ?? [] }
}

export async function logEvent(tenantId: string, propertyId: string, type: string, details: Record<string, any> = {}) {
  const { data: u } = await sb().auth.getUser()
  await sb().from('tenant_register_events').insert({ tenant_id: tenantId, property_id: propertyId, event_type: type, details, actor_id: u.user?.id ?? null })
}

export async function signedUrl(path: string, seconds = 600): Promise<string | null> {
  const { data } = await sb().storage.from(BUCKET).createSignedUrl(path, seconds)
  return data?.signedUrl ?? null
}

function validateFile(file: File) {
  const okType = file.type.startsWith('image/') || file.type === 'application/pdf'
  if (!okType) throw new Error('Please choose a photo (JPG/PNG) or a PDF')
  if (file.size > 12 * 1024 * 1024) throw new Error('File is too large (max 12 MB)')
}

/** Consent MUST exist first (also enforced by the database and the storage policy). */
export async function recordConsent(tenantId: string, propertyId: string, signedName: string, extra: Partial<Pick<RegisterRow, 'id_proof_type' | 'id_number_last4' | 'occupation' | 'organisation'>> = {}) {
  const { data: u } = await sb().auth.getUser()
  const { error } = await sb().from('tenant_register').upsert({
    tenant_id: tenantId, property_id: propertyId, consent_given: true, consent_at: new Date().toISOString(),
    consent_version: CONSENT_VERSION, consent_method: 'in_person', consent_signed_name: signedName.trim(),
    consent_recorded_by: u.user?.id ?? null, updated_at: new Date().toISOString(), ...extra,
  }, { onConflict: 'tenant_id' })
  if (error) throw error
  await logEvent(tenantId, propertyId, 'consent_recorded', { version: CONSENT_VERSION, signed_name: signedName.trim() })
}

export async function uploadDoc(propertyId: string, tenantId: string, kind: DocKind, file: File, previousPath?: string | null): Promise<string> {
  validateFile(file)
  const isPdf = file.type === 'application/pdf'
  const body: Blob = isPdf ? file : await compressImage(file)
  const ext = isPdf ? 'pdf' : 'jpg'
  const path = `${propertyId}/${tenantId}/${kind}-${crypto.randomUUID()}.${ext}`
  const { error } = await sb().storage.from(BUCKET).upload(path, body, { contentType: isPdf ? 'application/pdf' : 'image/jpeg', upsert: false })
  if (error) throw error
  const { error: e2 } = await sb().from('tenant_register').update({ [COLUMN[kind]]: path, updated_at: new Date().toISOString() }).eq('tenant_id', tenantId)
  if (e2) { await sb().storage.from(BUCKET).remove([path]).catch(() => {}); throw e2 }
  if (previousPath) await sb().storage.from(BUCKET).remove([previousPath]).catch(() => {})
  await logEvent(tenantId, propertyId, 'document_added', { kind })
  return path
}

export async function removeDoc(propertyId: string, tenantId: string, kind: DocKind, path: string) {
  await sb().storage.from(BUCKET).remove([path]).catch(() => {})
  const { error } = await sb().from('tenant_register').update({ [COLUMN[kind]]: null, updated_at: new Date().toISOString() }).eq('tenant_id', tenantId)
  if (error) throw error
  await logEvent(tenantId, propertyId, 'document_removed', { kind })
}

export async function removeAllDocs(propertyId: string, tenantId: string, reg: RegisterRow) {
  const paths = [reg.photo_path, reg.id_proof_front_path, reg.id_proof_back_path].filter(Boolean) as string[]
  if (paths.length) await sb().storage.from(BUCKET).remove(paths).catch(() => {})
  const { error } = await sb().from('tenant_register').update({ photo_path: null, id_proof_front_path: null, id_proof_back_path: null, updated_at: new Date().toISOString() }).eq('tenant_id', tenantId)
  if (error) throw error
  await logEvent(tenantId, propertyId, 'document_removed', { kind: 'all', count: paths.length })
}

export async function saveDetails(tenant: any, tenantPatch: Record<string, any>, registerPatch: Record<string, any>) {
  const changed = [...Object.keys(tenantPatch), ...Object.keys(registerPatch)]
  if (Object.keys(tenantPatch).length) await updateTenant(tenant.id, tenantPatch as any)
  if (Object.keys(registerPatch).length) {
    const { error } = await sb().from('tenant_register').upsert({ tenant_id: tenant.id, property_id: tenant.property_id, ...registerPatch, updated_at: new Date().toISOString() }, { onConflict: 'tenant_id' })
    if (error) throw error
  }
  if (changed.length) await logEvent(tenant.id, tenant.property_id, 'details_updated', { fields: changed })
}

export async function checkOutTenant(tenant: any, date: string, reason: string) {
  await updateTenant(tenant.id, { leaving_date: date, status: 'left' } as any) // DB trigger closes the stay + logs it
  await sb().from('tenant_stays').update({ check_out_reason: reason || null }).eq('tenant_id', tenant.id).eq('status', 'checked_out').eq('check_out_date', date)
  if (reason) await logEvent(tenant.id, tenant.property_id, 'details_updated', { fields: ['check_out_reason'], reason })
}

function tempPassword(): string {
  const a = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  let p = ''
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  for (const b of bytes) p += a[b % a.length]
  return p
}

export interface CheckInInput {
  propertyId: string; name: string; phone: string; room_id: string; bed_label: string; joining_date: string
  monthly_rent: number; deposit_amount: number; permanent_address: string; emergency_contact_name: string; emergency_contact: string
  id_proof_type: IdType; id_number_last4: string; occupation?: string; consentName: string
  photo: File; idFront: File; idBack?: File | null
}

/** Full check-in: tenant row (existing flow) → consent → private documents. Returns login details for the owner to hand over. */
export async function createCheckIn(input: CheckInInput) {
  const phone = input.phone.replace(/\D/g, '').slice(-10)
  const { data: dup } = await sb().from('tenants').select('id, status').eq('property_id', input.propertyId).eq('phone', phone).in('status', ['active', 'leaving', 'pending_approval', 'invited'])
  if ((dup ?? []).length > 0) throw new Error('A tenant with this mobile number is already registered in this property.')

  const password = tempPassword()
  const tenant: any = await addTenantByOwner({
    property_id: input.propertyId, room_id: input.room_id || null, bed_label: input.bed_label,
    name: input.name.trim(), phone, emergency_contact: input.emergency_contact.replace(/\D/g, '').slice(-10),
    joining_date: input.joining_date, monthly_rent: input.monthly_rent, deposit_amount: input.deposit_amount, deposit_paid: 0,
    notice_period_days: 30, password,
    // extra columns that already exist on tenants (spread into the insert by addTenantByOwner)
    permanent_address: input.permanent_address.trim(), emergency_contact_name: input.emergency_contact_name.trim(),
  } as any)

  try {
    await recordConsent(tenant.id, input.propertyId, input.consentName, { id_proof_type: input.id_proof_type, id_number_last4: input.id_number_last4 || null, occupation: input.occupation?.trim() || null })
    await uploadDoc(input.propertyId, tenant.id, 'photo', input.photo)
    await uploadDoc(input.propertyId, tenant.id, 'id_front', input.idFront)
    if (input.idBack) await uploadDoc(input.propertyId, tenant.id, 'id_back', input.idBack)
  } catch (e: any) {
    throw Object.assign(new Error(`Tenant was checked in, but saving documents failed (${e?.message ?? 'error'}). Open their record and add the documents again.`), { tenantId: tenant.id, password, partial: true })
  }
  return { tenant, password }
}

export const loadRooms = getRooms

/** What is missing from a record (drives the "Incomplete" badge). */
export function missingItems(t: any): string[] {
  const r: RegisterRow | null = t.register
  const out: string[] = []
  if (!r?.consent_given) out.push('Consent')
  if (!r?.photo_path) out.push('Photo')
  if (!r?.id_proof_front_path) out.push('ID proof')
  if (!t.permanent_address) out.push('Permanent address')
  if (!t.emergency_contact) out.push('Emergency contact')
  return out
}
