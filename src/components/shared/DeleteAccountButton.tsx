'use client'
import { useState } from 'react'
import { Trash2, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'

/** Self-service "Delete account" with a type-DELETE confirmation. Used by owner Settings and the tenant portal. */
export default function DeleteAccountButton({ variant = 'button', onOpen, role = 'owner' }: { variant?: 'button' | 'menu'; onOpen?: () => void; role?: 'owner' | 'tenant' }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit() {
    if (text !== 'DELETE') return
    setBusy(true)
    try {
      const res = await fetch('/api/account/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(data.error || 'Could not delete account'); setBusy(false); return }
      try { await createClient().auth.signOut() } catch {}
      toast.success('Your account was deleted')
      window.location.href = '/login'
    } catch {
      toast.error('Network error — please try again')
      setBusy(false)
    }
  }

  return (
    <>
      {variant === 'menu' ? (
        <button onClick={() => { onOpen?.(); setOpen(true) }}
          className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-red-500 hover:bg-red-50 transition">
          <Trash2 className="w-4 h-4" /> Delete account
        </button>
      ) : (
        <button onClick={() => setOpen(true)}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-red-300 px-5 text-sm font-semibold text-red-600 active:scale-[0.97]">
          <Trash2 className="h-4 w-4" /> Delete account
        </button>
      )}

      {open && (
        <>
          <div className="fixed inset-0 z-[70] bg-black/50" onClick={() => !busy && setOpen(false)} />
          <div className="fixed inset-x-4 top-1/2 z-[71] mx-auto max-w-md -translate-y-1/2 rounded-3xl bg-white p-6 text-neutral-900 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-extrabold">Delete your account?</h3>
              <button aria-label="Close" onClick={() => !busy && setOpen(false)}><X className="h-5 w-5 text-neutral-500" /></button>
            </div>
            <p className="mt-2 text-sm text-neutral-600">
              {role === 'owner'
                ? 'This permanently deletes your login and all properties, rooms, tenants, payments and other data stored under your account. This cannot be undone. Download a backup first if you need one.'
                : 'This permanently deletes your login. Your tenancy record stays with your property owner. This cannot be undone.'}
            </p>
            <label className="mt-4 block text-xs font-semibold text-neutral-600">Type <b>DELETE</b> to confirm</label>
            <input value={text} onChange={e => setText(e.target.value)} autoCapitalize="characters" autoComplete="off"
              className="mt-1.5 h-11 w-full rounded-2xl border border-neutral-300 px-4 text-sm focus:border-red-500 focus:outline-none" />
            <div className="mt-5 flex gap-3">
              <button onClick={() => setOpen(false)} disabled={busy} className="h-11 flex-1 rounded-2xl border border-neutral-300 text-sm font-semibold">Cancel</button>
              <button onClick={submit} disabled={busy || text !== 'DELETE'}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-red-600 text-sm font-semibold text-white disabled:opacity-40">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Delete forever
              </button>
            </div>
          </div>
        </>
      )}
    </>
  )
}
