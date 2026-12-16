import type { Metadata } from 'next'
import { LEGAL } from '@/lib/legal'

export const metadata: Metadata = { title: 'Privacy Policy — Rentivo' }

export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="text-sm text-neutral-500">Effective {LEGAL.effectiveDate}</p>
      <p>
        {LEGAL.appName} (&quot;we&quot;, &quot;us&quot;) is a rent and PG (paying-guest) property management app used by
        property owners, their staff and their tenants in India. This policy explains what information the app
        handles, why, who it is shared with, and the choices you have. It is written to follow the Digital Personal
        Data Protection Act, 2023 and Google Play&apos;s User Data policy.
      </p>

      <h2>Who is responsible for which data</h2>
      <p>
        Property owners use {LEGAL.appName} to run their business and decide which tenant details they collect.
        For tenant records an owner creates (name, phone, room, rent, deposit, KYC), the owner is the primary data
        fiduciary and we act as the processor that stores it securely on their behalf. For login and app-usage data we
        are the data fiduciary.
      </p>

      <h2>Information we handle</h2>
      <ul>
        <li><b>Account details:</b> name, phone number, email address, role (owner, staff, tenant) and login credentials (passwords are stored hashed by our authentication provider).</li>
        <li><b>Tenancy and payment records:</b> property, room and bed, rent amounts, deposits, due dates, payment history, receipts, reference numbers, electricity bills, expenses, complaints, notices and chat messages.</li>
        <li><b>Identity (KYC) information:</b> Aadhaar / PAN verification status and any ID documents or photos an owner or tenant chooses to upload. We do not verify identity with any government database; we store what you upload.</li>
        <li><b>Photos and files:</b> images or documents you pick or capture with the camera/gallery (for example ID proof, payment screenshots, complaint photos). The camera and gallery are accessed only when you tap the relevant button.</li>
        <li><b>Device and notification data:</b> a push-notification token and basic device/app-version information so we can deliver notifications and show the right app version.</li>
        <li><b>Usage and diagnostic data:</b> limited technical logs (errors, timestamps) used to keep the service secure and working.</li>
      </ul>
      <p>We do not collect your precise location, contacts, SMS, call logs or advertising ID.</p>

      <h2>How we use it</h2>
      <ul>
        <li>To provide the app: record rent, track dues and deposits, generate receipts and reports, handle complaints and notices.</li>
        <li>To send notifications you or your owner trigger (rent reminders, approvals, notices).</li>
        <li>To keep accounts and data secure, prevent misuse and fix bugs.</li>
        <li>To meet legal obligations. We do not sell personal data and we do not show third-party ads.</li>
      </ul>

      <h2>Who we share it with</h2>
      <p>Only with service providers that run the app for us, under confidentiality and security obligations:</p>
      <ul>
        <li><b>Supabase</b> — database, authentication and file storage.</li>
        <li><b>Vercel</b> — hosting of the web app and server functions.</li>
        <li><b>Google Firebase Cloud Messaging</b> — delivering push notifications to Android devices.</li>
        <li><b>Cashfree Payments India Pvt. Ltd.</b> — the payment gateway that processes online rent payments (UPI, cards, net banking). When you pay online, your name, mobile number, email (if saved) and the amount are sent to Cashfree. Your card, UPI and bank details are entered on Cashfree&apos;s secure payment page and are <b>never stored by {LEGAL.appName}</b>; we only keep the payment status, amount, method type and bank reference so we can show your history and receipts. Cashfree&apos;s own privacy policy applies to the data it handles.</li>
      </ul>
      <p>
        Within the app, a tenant&apos;s details are visible to the owner (and staff the owner authorises) of the property
        where they live, and a tenant sees only their own records. We may disclose data when required by law.
      </p>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit (HTTPS) and access is restricted by role-based database rules so an owner can
        only reach their own properties and a tenant only their own records. No system is perfectly secure, so please
        use a strong password and do not share it.
      </p>

      <h2>Retention</h2>
      <p>
        We keep data while your account is active. If you delete your account (see below) we delete the login and
        profile and, for owners, the property data linked to that account. Tenant tenancy records created by an owner
        stay with that owner and may be kept as long as the owner needs them for their own accounting or legal duties.
        Backups are overwritten on a rolling basis.
      </p>

      <h2>Your rights and choices</h2>
      <ul>
        <li>Access, correct or update your details in the app, or ask us or your owner to do it.</li>
        <li>Delete your account from <b>Settings → Danger Zone → Delete account</b> (owners) or from the profile menu (tenants), or use the <a href="/delete-account">account deletion page</a>.</li>
        <li>Turn push notifications off in Settings or in your phone&apos;s system settings.</li>
        <li>Withdraw consent or raise a grievance by writing to us at the email below.</li>
      </ul>

      <h2>Children</h2>
      <p>{LEGAL.appName} is intended for adults. We do not knowingly collect data from anyone under 18.</p>

      <h2>Changes to this policy</h2>
      <p>If we make material changes we will update the date above and, where appropriate, notify you in the app.</p>

      <h2>Contact / grievance</h2>
      <p>
        {LEGAL.company} — <a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>. We aim to respond within 7 days.
      </p>
    </>
  )
}
