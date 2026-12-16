import { createClient } from '@/lib/supabase/client'
import { compressImage, sha256Hex } from '@/lib/image'

export const UTR_REGEX = /^[A-Z0-9]{12,22}$/
export const MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024 // raw pick; it is compressed below the 5 MB bucket limit

export function normalizeUtr(v: string): string {
  return v.replace(/\s+/g, '').toUpperCase()
}

export function utrError(v: string): string | null {
  const n = normalizeUtr(v)
  if (!n) return 'Enter the UTR / transaction ID from your UPI app'
  if (!UTR_REGEX.test(n)) return 'UTR must be 12–22 letters/digits (see "Transaction ID" / "UPI Ref No." in your UPI app)'
  return null
}

/** True if this UTR is already pending/approved on any payment (database-level unique index also enforces it). */
export async function isUtrUsed(utr: string): Promise<boolean> {
  const { data, error } = await createClient().rpc('utr_already_used', { p_utr: utr })
  if (error) return false // the unique index will still catch it on insert
  return !!data
}

export function screenshotError(file: File | null): string | null {
  if (!file) return 'Upload the payment screenshot'
  if (!file.type.startsWith('image/')) return 'Please choose an image (JPG/PNG)'
  if (file.size > MAX_SCREENSHOT_BYTES) return 'Image is too large (max 10 MB)'
  return null
}

/** Uploads to private bucket under <property_id>/<tenant_id>/… (the path RLS expects) and returns the object path. */
export async function uploadPaymentScreenshot(file: File, propertyId: string, tenantId: string): Promise<string> {
  const blob = await compressImage(file)
  const path = `${propertyId}/${tenantId}/pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
  const { error } = await createClient().storage.from('payment-screenshots').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}

export async function removePaymentScreenshot(path: string) {
  await createClient().storage.from('payment-screenshots').remove([path]).catch(() => {})
}

export const screenshotHash = (file: File) => sha256Hex(file)

/** True if this exact screenshot file already backs a pending/approved payment. */
export async function isScreenshotUsed(hash: string): Promise<boolean> {
  const { data, error } = await createClient().rpc('screenshot_already_used', { p_hash: hash })
  if (error) return false // 47 not applied yet → the unique index (if present) is the backstop
  return !!data
}
