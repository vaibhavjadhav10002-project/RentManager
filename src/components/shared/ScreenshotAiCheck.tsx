'use client'
import { useState } from 'react'
import { Sparkles, CheckCircle2, AlertTriangle, XCircle, Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { ocrImage, analyzeScreenshot, type ScreenshotCheck } from '@/lib/upi/ocr'
import { compressImage } from '@/lib/image'

interface Props { path: string; utr?: string | null; amount: number; upiId?: string | null; payeeName?: string | null }

/** Owner-side, free, on-device check. Advisory only — confirm in your bank/UPI app, then Approve/Reject yourself. */
export default function ScreenshotAiCheck({ path, utr, amount, upiId, payeeName }: Props) {
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [res, setRes] = useState<ScreenshotCheck | null>(null)
  const [err, setErr] = useState<string | null>(null)

  async function run() {
    setBusy(true); setErr(null); setRes(null); setProgress(0)
    try {
      const { data, error } = await createClient().storage.from('payment-screenshots').createSignedUrl(path, 120)
      if (error || !data?.signedUrl) throw new Error('Could not open the screenshot')
      const img = await (await fetch(data.signedUrl)).blob()
      const text = await ocrImage(await compressImage(new File([img], 'shot.jpg', { type: img.type || 'image/jpeg' })), setProgress)
      setRes(analyzeScreenshot(text, { utr: utr ?? undefined, amount, upiId, payeeName }))
    } catch (e: any) {
      setErr(e?.message || 'Could not run the check')
    }
    setBusy(false)
  }

  const Row = ({ ok, label }: { ok: boolean | null; label: string }) => (
    <div className="flex items-center gap-2 text-sm">
      {ok === null ? <AlertTriangle className="w-4 h-4 text-owner-muted-subtle" /> : ok ? <CheckCircle2 className="w-4 h-4 text-green-600" /> : <XCircle className="w-4 h-4 text-red-500" />}
      <span className="text-owner-fg">{label}</span>
    </div>
  )

  return (
    <div className="rounded-2xl border border-owner-border p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-owner-fg"><Sparkles className="w-4 h-4 text-owner-primary" /> AI screenshot check</div>
        <button onClick={run} disabled={busy} className="rounded-xl bg-owner-primary/10 px-3 py-1.5 text-xs font-bold text-owner-primary disabled:opacity-60 flex items-center gap-1.5">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{busy ? `Reading… ${Math.round(progress * 100)}%` : res ? 'Run again' : 'Run check'}
        </button>
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
      {res && (
        <div className="space-y-1.5">
          {!res.readable && <p className="text-xs text-amber-700">Screenshot is blurry or too small to read. Verify manually.</p>}
          <Row ok={res.utrFound} label={res.utrFound ? 'UTR found in screenshot' : 'UTR NOT found in screenshot'} />
          <Row ok={res.amountFound} label={res.amountFound ? 'Amount matches' : 'Amount not found'} />
          {res.payeeFound !== null && <Row ok={res.payeeFound} label={res.payeeFound ? 'Paid to your UPI ID / name' : 'Your UPI ID / name not seen'} />}
          <Row ok={res.status === 'success' ? true : res.status === 'unknown' ? null : false} label={res.status === 'success' ? 'Shows a successful payment' : res.status === 'failed' ? 'Shows a FAILED payment' : res.status === 'pending' ? 'Shows PENDING payment' : 'Payment status not visible'} />
          {res.verdict === 'mismatch' && res.utrCandidates[0] && !res.utrFound && <p className="text-xs text-red-600">Screenshot shows UTR {res.utrCandidates[0]}, tenant typed {utr}.</p>}
        </div>
      )}
      <p className="text-[11px] text-owner-muted-subtle">Free on-phone text reading — it cannot prove money arrived or spot an edited image. Always confirm the UTR in your bank / UPI app before approving.</p>
    </div>
  )
}
