'use client'
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { signedUrls } from '@/lib/moveIn/api'

/** Thumbnails for private move-in photos (signed URLs). `onRemove` shows an ✕ (owner editing only). */
export default function MoveInPhotoStrip({ paths, onRemove }: { paths: string[]; onRemove?: (path: string) => void }) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = paths.join('|')
  useEffect(() => {
    let alive = true
    signedUrls(paths).then(u => { if (alive) setUrls(u) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!paths.length) return null
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {paths.map(p => (
        <div key={p} className="relative shrink-0">
          {urls[p]
            // eslint-disable-next-line @next/next/no-img-element
            ? <a href={urls[p]} target="_blank" rel="noreferrer"><img src={urls[p]} alt="Room photo" className="h-16 w-16 rounded-lg object-cover border border-black/10" /></a>
            : <div className="h-16 w-16 rounded-lg bg-black/10 animate-pulse" />}
          {onRemove && <button aria-label="Remove photo" onClick={() => onRemove(p)} className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-white"><X className="h-3 w-3" /></button>}
        </div>
      ))}
    </div>
  )
}
