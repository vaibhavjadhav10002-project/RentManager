import type { Metadata } from 'next'
import { LEGAL } from '@/lib/legal'

export const metadata: Metadata = { title: 'Terms of Service — Rentivo' }

export default function TermsPage() {
  return (
    <>
      <h1>Terms of Service</h1>
      <p className="text-sm text-neutral-500">Effective {LEGAL.effectiveDate}</p>
      <p>
        By creating an account or using {LEGAL.appName} you agree to these terms. If you do not agree, please do not
        use the app.
      </p>

      <h2>The service</h2>
      <p>
        {LEGAL.appName} is a tool that helps property owners manage PGs, tenants, rent, expenses, notices and
        complaints, and lets tenants view their own tenancy and payment information. We are a software provider; we are
        not a party to any rental agreement between an owner and a tenant, and we do not collect or hold rent on
        anyone&apos;s behalf.
      </p>

      <h2>Accounts</h2>
      <ul>
        <li>Tenant and staff accounts are created by a property owner or administrator. Keep your login details private and tell us promptly if you suspect misuse.</li>
        <li>You are responsible for activity under your account and for the accuracy of the information you enter.</li>
      </ul>

      <h2>Acceptable use</h2>
      <ul>
        <li>Do not upload unlawful, misleading or infringing content, or another person&apos;s documents without their permission.</li>
        <li>Do not attempt to access data that is not yours, disrupt the service, or reverse-engineer it.</li>
        <li>Owners must have a lawful basis and any required consent before storing tenants&apos; identity details.</li>
      </ul>

      <h2>Payments and records</h2>
      <p>
        Payment entries, receipts and reports reflect what owners, staff and tenants record in the app. Any UPI or
        other payment is made directly between the tenant and the owner through the payment app you choose; verify
        amounts and recipients before paying. Where the owner has enabled online payment, the payment is processed by
        Cashfree Payments; rent is marked paid only after Cashfree confirms the payment to us, and refunds or
        disputes for online payments are handled between the tenant, the owner and the payment provider. Owners are responsible for the accuracy of dues, late fees and deposits
        they configure.
      </p>

      <h2>Your content</h2>
      <p>
        You keep ownership of the data you put into the app. You give us permission to store and process it only to
        run the service as described in our <a href="/privacy">Privacy Policy</a>.
      </p>

      <h2>Availability and changes</h2>
      <p>
        We work to keep the service available but do not guarantee uninterrupted operation. We may update or change
        features. Keep your own copy of important records using the in-app backup/export tools.
      </p>

      <h2>Termination</h2>
      <p>
        You may stop using the app and delete your account at any time (see <a href="/delete-account">Delete account</a>).
        We may suspend accounts that breach these terms or put the service or other users at risk.
      </p>

      <h2>Liability</h2>
      <p>
        To the extent permitted by law, the service is provided &quot;as is&quot; and we are not liable for indirect or
        consequential loss, or for disputes between owners and tenants. Nothing here limits rights that cannot be
        excluded under applicable law.
      </p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of India.</p>

      <h2>Contact</h2>
      <p><a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a></p>
    </>
  )
}
