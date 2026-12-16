import { NextResponse } from 'next/server'
import { createClient as createServerClient } from '@/lib/supabase/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

type Admin = SupabaseClient

/** Recursively delete everything under `prefix` in a Storage bucket (best-effort). */
async function removeFolder(admin: Admin, bucket: string, prefix: string) {
  const files: string[] = []
  const walk = async (dir: string) => {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage.from(bucket).list(dir, { limit: 1000, offset })
      if (error || !data || data.length === 0) break
      for (const item of data) {
        const full = `${dir}/${item.name}`
        if (item.id === null) await walk(full) // folder placeholder
        else files.push(full)
      }
      if (data.length < 1000) break
    }
  }
  await walk(prefix)
  for (let i = 0; i < files.length; i += 100) {
    await admin.storage.from(bucket).remove(files.slice(i, i + 100))
  }
}

/**
 * Self-service account deletion (Google Play "account deletion" requirement).
 * Requires a real session and an explicit { confirm: 'DELETE' } body.
 * Removing the auth user cascades to the profile and (for owners) their
 * properties/tenants/payments via the schema's ON DELETE CASCADE rules; a
 * tenant's record kept by their owner just loses its login link
 * (tenants.auth_user_id → ON DELETE SET NULL).
 */
export async function POST(req: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await req.json().catch(() => ({}))
    if (body?.confirm !== 'DELETE') {
      return NextResponse.json({ error: 'Type DELETE to confirm.' }, { status: 400 })
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) return NextResponse.json({ error: 'Server is not configured for account deletion.' }, { status: 500 })

    const admin = createClient(url, key, { auth: { persistSession: false } })

    const { data: profile } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle()
    if (profile?.role === 'super_admin') {
      return NextResponse.json({ error: 'Administrator accounts cannot be deleted from the app.' }, { status: 403 })
    }

    // Owners: purge uploaded files (KYC docs, backups) before the DB rows that
    // describe them disappear. Tenants' uploaded docs belong to their owner and are kept.
    if (profile?.role === 'pg_owner') {
      try {
        const { data: props } = await admin.from('properties').select('id').eq('owner_id', user.id)
        for (const p of props ?? []) {
          await removeFolder(admin, 'tenant-documents', p.id)
          await removeFolder(admin, 'tenant-documents', `pending-onboarding/${p.id}`)
        }
        await removeFolder(admin, 'automatic-backups', user.id)
      } catch (e) {
        console.error('[account/delete] storage cleanup (continuing)', e)
      }
    }

    const { error } = await admin.auth.admin.deleteUser(user.id)
    if (error) {
      console.error('[account/delete] failed', error.message)
      return NextResponse.json({ error: 'We could not delete this account automatically. Please email support and we will do it for you.' }, { status: 409 })
    }

    await supabase.auth.signOut().catch(() => {})
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[account/delete] unexpected', e)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
