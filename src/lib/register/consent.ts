export const CONSENT_VERSION = 'v1-2026-12'

export const ID_TYPES = [
  { value: 'aadhaar_masked', label: 'Aadhaar (masked copy)' },
  { value: 'voter_id', label: 'Voter ID' },
  { value: 'driving_licence', label: 'Driving licence' },
  { value: 'passport', label: 'Passport' },
  { value: 'pan', label: 'PAN card' },
  { value: 'college_id', label: 'College / school ID' },
  { value: 'office_id', label: 'Office / employee ID' },
  { value: 'other', label: 'Other government ID' },
] as const
export type IdType = (typeof ID_TYPES)[number]['value']
export const idTypeLabel = (v?: string | null) => ID_TYPES.find(t => t.value === v)?.label ?? '—'

/** Shown to the tenant BEFORE any photo/ID is collected; a snapshot of the version is stored with the consent. */
export function consentText(propertyName: string): string[] {
  return [
    `${propertyName} will keep a private digital record of my name, mobile number, photograph, identity proof, permanent address and emergency contact.`,
    'This is used only for tenant record-keeping and safety at the PG, and may be shared with the police or other authorities only when the law requires it.',
    'My documents are stored privately and can be opened only by the PG owner/manager. They are not shared with other tenants or used for marketing.',
    'For Aadhaar I will give only a masked copy (first 8 digits hidden) and only the last 4 digits are noted. The full Aadhaar number is not recorded.',
    'I can ask for my documents to be deleted after I check out, except where the law requires the PG to keep them.',
    'This register is a record-keeping tool. It is not a police verification certificate.',
  ]
}

export const maskId = (type?: string | null, last4?: string | null) => {
  if (!last4) return '—'
  return type === 'aadhaar_masked' ? `XXXX XXXX ${last4}` : `••••${last4}`
}
