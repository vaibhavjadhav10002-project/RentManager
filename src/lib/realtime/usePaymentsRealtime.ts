'use client'
import { useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'

/**
 * Calls `onChange` whenever a payment row the signed-in user can see is
 * inserted/updated (Supabase Realtime respects RLS, so an owner only receives
 * events for their own properties). Debounced so a burst causes one refresh.
 */
export function usePaymentsRealtime(onChange: (payload: any) => void, enabled = true) {
  const cb = useRef(onChange)
  cb.current = onChange

  useEffect(() => {
    if (!enabled) return
    const sb = createClient()
    let timer: ReturnType<typeof setTimeout> | undefined
    const channel = sb
      .channel(`payments-live-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, (payload) => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => cb.current(payload), 500)
      })
      .subscribe()
    return () => {
      if (timer) clearTimeout(timer)
      sb.removeChannel(channel)
    }
  }, [enabled])
}
