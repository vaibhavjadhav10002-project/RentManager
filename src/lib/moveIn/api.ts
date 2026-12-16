import { createClient } from '@/lib/supabase/client'
import { compressImage } from '@/lib/image'

export type ItemCondition = 'new' | 'good' | 'fair' | 'damaged' | 'missing'
export interface MoveInItem { id: string; checklist_id: string; sort_order: number; name: string; quantity: number; condition: ItemCondition; notes: string | null; photo_paths: string[] }
export interface MoveInChecklist {
  id: string; tenant_id: string; property_id: string; room_label: string | null
  status: 'draft' | 'shared' | 'acknowledged'; owner_notes: string | null
  shared_at: string | null; acknowledged_at: string | null; tenant_note: string | null; tenant_remarks: Record<string, string>
  items: MoveInItem[]
}

export const COMMON_ITEMS = ['Bed / cot', 'Mattress', 'Pillow', 'Cupboard / wardrobe', 'Study table', 'Chair', 'Ceiling fan', 'Tube light / bulb', 'Window & curtains', 'Door lock & keys', 'Mirror', 'Attached bathroom fixtures', 'Geyser', 'AC', 'Power sockets & switches', 'Walls & paint']
export const CONDITIONS: { value: ItemCondition; label: string }[] = [
  { value: 'new', label: 'New' }, { value: 'good', label: 'Good' }, { value: 'fair', label: 'Fair' },
  { value: 'damaged', label: 'Damaged' }, { value: 'missing', label: 'Missing' },
]

const sb = () => createClient()
const withSortedItems = (c: any): MoveInChecklist => ({ ...c, items: [...(c.items ?? [])].sort((a: MoveInItem, b: MoveInItem) => a.sort_order - b.sort_order) })

export async function getChecklist(tenantId: string): Promise<MoveInChecklist | null> {
  const { data, error } = await sb().from('move_in_checklists').select('*, items:move_in_items(*)').eq('tenant_id', tenantId).maybeSingle()
  if (error) throw error
  return data ? withSortedItems(data) : null
}

export async function getChecklistStatuses(propertyId: string): Promise<Record<string, MoveInChecklist['status']>> {
  const { data, error } = await sb().from('move_in_checklists').select('tenant_id, status').eq('property_id', propertyId)
  if (error) throw error
  return Object.fromEntries((data ?? []).map((r: any) => [r.tenant_id, r.status]))
}

export async function createChecklist(input: { tenantId: string; propertyId: string; roomLabel: string | null; presetItems?: string[] }): Promise<MoveInChecklist> {
  const { data: u } = await sb().auth.getUser()
  const { data, error } = await sb().from('move_in_checklists').insert({ tenant_id: input.tenantId, property_id: input.propertyId, room_label: input.roomLabel, created_by: u.user?.id ?? null }).select().single()
  if (error) throw error
  const names = input.presetItems ?? []
  if (names.length) {
    const { error: e2 } = await sb().from('move_in_items').insert(names.map((name, i) => ({ checklist_id: data.id, name, sort_order: i, quantity: 1, condition: 'good' })))
    if (e2) throw e2
  }
  return (await getChecklist(input.tenantId))!
}

export async function addItem(checklistId: string, name: string, sortOrder: number): Promise<MoveInItem> {
  const { data, error } = await sb().from('move_in_items').insert({ checklist_id: checklistId, name, sort_order: sortOrder }).select().single()
  if (error) throw error
  return data as MoveInItem
}
export async function updateItem(id: string, patch: Partial<Pick<MoveInItem, 'name' | 'quantity' | 'condition' | 'notes' | 'photo_paths'>>) {
  const { error } = await sb().from('move_in_items').update(patch).eq('id', id)
  if (error) throw error
}
export async function deleteItem(id: string, photoPaths: string[] = []) {
  if (photoPaths.length) await sb().storage.from('move-in-photos').remove(photoPaths).catch(() => {})
  const { error } = await sb().from('move_in_items').delete().eq('id', id)
  if (error) throw error
}
export async function updateChecklist(id: string, patch: Record<string, unknown>) {
  const { error } = await sb().from('move_in_checklists').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}
/** Share with the tenant (they can now see it and acknowledge). */
export const shareChecklist = (id: string) => updateChecklist(id, { status: 'shared', shared_at: new Date().toISOString(), acknowledged_at: null, tenant_note: null, tenant_remarks: {} })
/** Back to draft so the owner can edit; clears the acknowledgement. */
export const reopenChecklist = (id: string) => updateChecklist(id, { status: 'draft', acknowledged_at: null, tenant_note: null, tenant_remarks: {} })

export async function uploadItemPhoto(propertyId: string, tenantId: string, checklistId: string, file: File): Promise<string> {
  const blob = await compressImage(file)
  const path = `${propertyId}/${tenantId}/${checklistId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
  const { error } = await sb().storage.from('move-in-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}
export async function removePhoto(path: string) { await sb().storage.from('move-in-photos').remove([path]).catch(() => {}) }
export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {}
  const { data } = await sb().storage.from('move-in-photos').createSignedUrls(paths, 600)
  return Object.fromEntries((data ?? []).filter((d: any) => d.signedUrl).map((d: any) => [d.path, d.signedUrl]))
}

export async function acknowledge(checklistId: string, note: string, remarks: Record<string, string>) {
  const { error } = await sb().rpc('acknowledge_move_in_checklist', { p_checklist_id: checklistId, p_note: note, p_remarks: remarks })
  if (error) throw error
}
