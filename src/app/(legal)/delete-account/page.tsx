import type { Metadata } from 'next'
import { LEGAL } from '@/lib/legal'

export const metadata: Metadata = { title: 'Delete your account — Rentivo' }

export default function DeleteAccountPage() {
  return (
    <>
      <h1>Delete your {LEGAL.appName} account</h1>
      <p>You can delete your account and the data tied to it at any time.</p>

      <h2>Option 1 — inside the app (fastest)</h2>
      <ul>
        <li><b>Owners:</b> open <b>More → Settings</b>, scroll to <b>Danger Zone</b> and tap <b>Delete account</b>.</li>
        <li><b>Tenants:</b> tap your profile (top right) and choose <b>Delete account</b>.</li>
        <li>Type <b>DELETE</b> to confirm. You will be signed out and the account is removed immediately.</li>
      </ul>

      <h2>Option 2 — by email</h2>
      <p>
        If you can no longer sign in, email <a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a> from the
        email address or mention the phone number linked to your account, with the subject
        &quot;Delete my account&quot;. We verify the request and complete it within 7 days.
      </p>

      <h2>What gets deleted</h2>
      <ul>
        <li>Your login, profile, notification tokens and chat preferences.</li>
        <li><b>Owners:</b> the properties, rooms, tenants, payments, expenses, notices and other business data stored under your account are permanently deleted. Download a backup first from <b>More → Backup</b> if you need a copy.</li>
        <li><b>Tenants:</b> your login is removed. Your tenancy record (rent, deposit and payment history) is held by your property owner for their accounting and legal needs; ask the owner if you want it removed.</li>
      </ul>

      <h2>What may be kept</h2>
      <p>
        Data we are legally required to keep, and short-lived encrypted backups that are overwritten on a rolling
        basis, may remain for a limited period after deletion.
      </p>
    </>
  )
}
