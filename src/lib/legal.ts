/**
 * Legal/contact details shown on the public Privacy, Terms and Delete-account
 * pages. Set these in your environment (Vercel → Settings → Environment
 * Variables) BEFORE submitting to Google Play — the Play listing needs a
 * privacy-policy URL that shows a real, reachable contact.
 */
export const LEGAL = {
  appName: 'Rentivo',
  company: process.env.NEXT_PUBLIC_COMPANY_NAME || 'Rentivo',
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@rentivo.app',
  effectiveDate: '14 December 2026',
}
