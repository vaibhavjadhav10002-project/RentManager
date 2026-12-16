'use client'
import { ShieldCheck } from 'lucide-react'
import { consentText } from '@/lib/register/consent'

/** Consent shown BEFORE any personal document is collected. */
export default function ConsentBox({ propertyName, tenantName, signedName, setSignedName, agreed, setAgreed }: {
  propertyName: string; tenantName: string; signedName: string; setSignedName: (v: string) => void; agreed: boolean; setAgreed: (v: boolean) => void
}) {
  return (
    <div className="rounded-2xl border border-owner-primary/30 bg-owner-primary/5 p-4 space-y-3">
      <div className="flex items-center gap-2 text-sm font-bold text-owner-fg"><ShieldCheck className="h-4 w-4 text-owner-primary" /> Tenant consent</div>
      <p className="text-[11px] text-owner-muted">Read this to the tenant (or let them read it) before collecting any photo or ID.</p>
      <ul className="list-disc pl-5 space-y-1 text-xs text-owner-fg">
        {consentText(propertyName).map(l => <li key={l}>{l}</li>)}
      </ul>
      <label className="flex items-start gap-2 text-xs text-owner-fg cursor-pointer">
        <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 accent-owner-primary h-4 w-4" />
        <span>{tenantName || 'The tenant'} has read this and <b>agrees</b> to these details and documents being recorded.</span>
      </label>
      <input value={signedName} onChange={e => setSignedName(e.target.value)} placeholder="Tenant types their full name as acceptance"
        className="w-full h-11 rounded-2xl border border-owner-border bg-owner-surface px-4 text-sm" />
    </div>
  )
}
