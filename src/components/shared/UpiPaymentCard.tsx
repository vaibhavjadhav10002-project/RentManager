'use client'
import { Copy } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { toast } from 'sonner'
import { formatINR, upiPaymentLinks } from '@/lib/utils'
import UpiPayButtons from './UpiPayButtons'

interface Props { upiId: string; payeeName: string; amount: number; note: string }

/** Owner's UPI ID + a scannable QR (amount pre-filled) + one-tap buttons for GPay / PhonePe / Paytm. Free: plain UPI deep links. */
export default function UpiPaymentCard({ upiId, payeeName, amount, note }: Props) {
  const link = upiPaymentLinks(upiId, payeeName, amount, note).generic

  async function copy() {
    try { await navigator.clipboard.writeText(upiId); toast.success('UPI ID copied') }
    catch { toast.error('Could not copy — please select and copy the UPI ID manually') }
  }

  return (
    <div className="rounded-tenant-xl border border-tenant-border p-4 space-y-3">
      <div className="flex flex-col items-center gap-2">
        <div className="rounded-xl bg-white p-2.5 border border-tenant-border">
          <QRCodeSVG value={link} size={168} level="M" />
        </div>
        <p className="text-[11px] text-tenant-muted-subtle text-center">Scan with any UPI app (PhonePe, Google Pay, Paytm, BHIM…)</p>
      </div>
      <div className="flex items-center justify-between gap-2 rounded-tenant-xl bg-tenant-surface-hover px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase text-tenant-muted-subtle">Pay to UPI ID</div>
          <div className="text-sm font-bold text-tenant-fg truncate">{upiId}</div>
          <div className="text-[11px] text-tenant-muted truncate">{payeeName} · {formatINR(amount)}</div>
        </div>
        <button onClick={copy} className="shrink-0 flex items-center gap-1 rounded-lg border border-tenant-border bg-tenant-surface-elevated px-2.5 py-1.5 text-xs font-semibold text-tenant-fg active:scale-95">
          <Copy className="w-3.5 h-3.5" /> Copy
        </button>
      </div>
      <UpiPayButtons upiId={upiId} payeeName={payeeName} amount={amount} note={note} />
    </div>
  )
}
