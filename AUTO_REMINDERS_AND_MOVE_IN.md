# Auto rent reminders + Move-in checklist

## 1. Automatic rent reminders
**What it does:** every morning (~9:00 AM IST) the server checks each property that has it switched on. For every active tenant with unpaid rent it works out the oldest unpaid month (same ledger as the rest of the app: advances, approved leave, approved due-date extensions) and sends **one** message for the latest stage reached:
`N days before due` → `on due date` → `overdue by X days` (all configurable, defaults 3 / on / 1,3,7).
- **Push notification** goes to the tenant automatically (Web Push + Android FCM, free).
- **WhatsApp**: free WhatsApp cannot be sent automatically, so a ready-to-send message (your existing templates, variables filled) is queued in **Inbox → WhatsApp**; you tap once to send.
- You also get a push summary ("5 tenants notified, 3 WhatsApp messages ready").
- Each stage is sent **once** per tenant per month (`auto_reminder_log`, claimed before sending, so retries/overlaps never double-send). Tenants who paid, joined in the last 3 days, or have an extension that hasn't expired are skipped.

**Setup**
1. Run `supabase/48_auto_rent_reminders.sql` in the Supabase SQL Editor.
2. Vercel env vars (already needed for backups/push): `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `FIREBASE_SERVICE_ACCOUNT_JSON` (for Android push). `vercel.json` now also schedules `/api/cron/rent-reminders` daily at 03:30 UTC (9:00 AM IST). Vercel Hobby allows this (2 daily crons).
3. In the app: **Inbox → Settings → Automatic rent reminders** → turn on, adjust days, press **Preview** (shows who would get a reminder right now, sends nothing) and **Send now** to test. Redeploy once so the cron is registered.

**Notes**
- The cron runs on UTC servers; the day boundary is computed in IST.
- Tenants only get push if they installed the app / allowed notifications; WhatsApp messages still go out through your Inbox either way.
- Per-tenant opt-out isn't included; turn the feature off per property in Settings.

## 2. Move-in checklist
**Owner:** More → **Move-in Checklist** → pick a tenant → "Start with common room items" (bed, mattress, fan, …) or empty → set quantity + condition (New/Good/Fair/Damaged/Missing), notes, add up to 4 photos per item → **Send to tenant** (they get a push).
**Tenant:** a "Move-in checklist" card appears on their home tab → they review items/photos, write what doesn't match, and tap **Acknowledge**.
**After acknowledgement** the record is locked (database trigger). The owner can **Reopen** (clears the acknowledgement) to edit and re-send. Both sides can download a **PDF**.

**Setup:** run `supabase/49_move_in_checklist.sql` (creates tables, RLS, the private `move-in-photos` bucket and the `acknowledge_move_in_checklist()` function).

**Security:** owners only access checklists/photos of their own properties (`owns_property`); tenants can only *read* their own checklist after it is shared and acknowledge it through a single RPC (no UPDATE rights); photos are private (signed URLs), JPG/PNG/WebP ≤ 5 MB.
