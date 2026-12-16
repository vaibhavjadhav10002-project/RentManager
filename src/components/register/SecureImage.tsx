'use client'
import { useEffect, useState } from 'react'
import { FileText, ImageOff } from 'lucide-react'
import { signedUrl } from '@/lib/register/api'

/** Private document viewer: short-lived signed URL, never a public link. */
export default function SecureImage({ path, className = 'h-24 w-24', alt }: { path: string; className?: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const isPdf = path.toLowerCase().endsWith('.pdf')
  useEffect(() => {
    let alive = true
    signedUrl(path).then(u => { if (!alive) return; u ? setUrl(u) : setFailed(true) })
    return () => { alive = false }
  }, [path])
  if (failed) return <div className={`${className} flex items-center justify-center rounded-xl bg-owner-surface-hover text-owner-muted`}><ImageOff className="h-5 w-5" /></div>
  if (!url) return <div className={`${className} rounded-xl bg-owner-surface-hover animate-pulse`} />
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block">
      {isPdf
        ? <div className={`${className} flex flex-col items-center justify-center gap-1 rounded-xl border border-owner-border bg-owner-surface-hover text-owner-muted text-[11px]`}><FileText className="h-6 w-6" />PDF</div>
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={url} alt={alt} className={`${className} rounded-xl object-cover border border-owner-border`} />}
    </a>
  )
}
