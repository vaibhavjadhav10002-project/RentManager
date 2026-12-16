'use client'
import { useState } from 'react'
import { Loader2, ShieldCheck, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { formatINR } from '@/lib/utils'
import { createOrder, openCashfreeCheckout, verifyUntilSettled, type VerifyResult } from '@/lib/cashfree/client'
import { CASHFREE_MODE } from '@/lib/cashfree/config'

interface Props {
  kind: 'rent' | 'deposit'
  /** Amount shown to the tenant (the SERVER recomputes the real amount). */
  amount: number
  /** Called after Cashfree confirms the payment (rent is now PAID). */
  onPaid: (r: VerifyResult) => void | Promise<void>
  /** Called when the server-side amount differs from what the screen showed. */
  onAmountChanged?: () => void | Promise<void>
}

type Phase = 'idle' | 'creating' | 'paying' | 'confirming'

export default function PayOnlineButton({ kind, amount, onPaid, onAmountChanged }: Props) {
  const [phase, setPhase] = useState<Phase>('idle')
  const busy = phase !== 'idle'

  async function confirm(orderId: string) {
    setPhase('confirming')
    const r = await verifyUntilSettled(orderId)
    if (r.status === 'paid') {
      toast.success(`Payment of ${formatINR(r.amount ?? amount)} received — thank you!`)
      await onPaid(r)
    } else if (r.status === 'pending') {
      toast.info('Payment is still processing. Your dues will update automatically once the bank confirms.')
    } else if (r.status === 'mismatch') {
      toast.error('We received a payment that does not match the bill. Please contact your owner.')
    } else {
      toast.error(r.message ? `Payment failed: ${r.message}` : 'Payment was not completed. You can try again.')
    }
  }

  async function start() {
    if (busy) return
    try {
      setPhase('creating')
      const order = await createOrder(kind)
      if (Math.abs(order.amount - amount) > 0.5) {
        toast.error(`The amount due is now ${formatINR(order.amount)}. Please review and pay again.`)
        await onAmountChanged?.()
        setPhase('idle')
        return
      }

      setPhase('paying')
      let result: any
      try {
        result = await openCashfreeCheckout(order.payment_session_id)
      } catch (e: any) {
        toast.error(e?.message || 'Could not open the payment window')
        setPhase('idle')
        return
      }

      // Whatever the popup reported (success, failure, or closed), the server asks
      // Cashfree for the truth — the browser result is never trusted.
      if (result?.error && !result?.paymentDetails) {
        const r = await verifyUntilSettled(order.order_id, 1, 0).catch(() => null)
        if (r?.status === 'paid') { await confirm(order.order_id) }
        else toast(result.error?.message ? String(result.error.message) : 'Payment cancelled')
      } else {
        await confirm(order.order_id)
      }
    } catch (e: any) {
      if (e?.status === 409 && /just paid/i.test(e?.message ?? '')) await onAmountChanged?.()
      toast.error(e?.message || 'Could not start the payment')
    }
    setPhase('idle')
  }

  return (
    <div>
      <button
        onClick={start}
        disabled={busy || amount <= 0}
        className="w-full py-3 bg-tenant-primary hover:bg-tenant-primary-hover text-white rounded-tenant-xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 transition active:scale-[0.98]"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Smartphone className="w-4 h-4" />}
        {phase === 'creating' ? 'Preparing secure payment…' : phase === 'paying' ? 'Complete payment in the window…' : phase === 'confirming' ? 'Confirming with your bank…' : `Pay ${formatINR(amount)} online`}
      </button>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-tenant-muted-subtle">
        <ShieldCheck className="w-3.5 h-3.5" /> UPI (PhonePe, Google Pay…), cards &amp; net banking · secured by Cashfree
        {CASHFREE_MODE === 'sandbox' && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-700">TEST MODE</span>}
      </p>
    </div>
  )
}
