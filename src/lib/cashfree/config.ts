/** Online payments are opt-in per deployment so nothing changes until you switch them on. */
export const CASHFREE_ENABLED = process.env.NEXT_PUBLIC_CASHFREE_ENABLED === 'true'
export const CASHFREE_MODE: 'sandbox' | 'production' =
  process.env.NEXT_PUBLIC_CASHFREE_ENV === 'production' ? 'production' : 'sandbox'
