'use client'
import { useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

/** Shows a payment screenshot from the PRIVATE bucket via a 5-minute signed URL (storage RLS limits it to the property's owner / that tenant). */
export default function PaymentScreenshot({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    createClient().storage.from('payment-screenshots').createSignedUrl(path, 300).then(({ data, error }) => {
      if (!alive) return
      if (error || !data?.signedUrl) setFailed(true)
      else setUrl(data.signedUrl)
    })
    return () => { alive = false }
  }, [path])

  if (failed) return <div className="flex items-center gap-2 rounded-xl bg-owner-surface-hover px-3 py-3 text-xs text-owner-muted"><ImageOff className="w-4 h-4" /> Screenshot could not be loaded</div>
  if (!url) return <div className="h-40 rounded-xl bg-owner-surface-hover animate-pulse" />
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <a href={url} target="_blank" rel="noreferrer" className="block">
      <img src={url} alt="Payment screenshot" className="w-full max-h-72 object-contain rounded-xl border border-owner-border bg-black/5" />
      <span className="mt-1 block text-[11px] text-owner-muted-subtle">Tap to open full size</span>
    </a>
  )
}
