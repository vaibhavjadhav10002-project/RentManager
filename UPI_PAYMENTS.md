# Free UPI rent payments (no gateway, no fees)

## Flow
1. Tenant opens **Pay Rent** → sees the PG owner's **UPI ID (copy button) + QR code** (amount pre-filled) and GPay / PhonePe / Paytm / "any UPI app" buttons.
2. Tenant pays in their UPI app, then enters the **UTR / transaction ID** and uploads the **payment screenshot**.
3. A `payments` row is saved with `approval_status = 'pending_approval'` (**PENDING**). Nothing is marked paid.
4. Owner sees it on the **Dashboard → Payment requests** and **Approvals → Payments** (UTR + screenshot shown) and taps **Approve** or **Reject** (optional reason).
5. Only on **Approve** the row becomes `approved` → the rent ledger counts it → month shows **PAID**, dashboard numbers update, **receipt** becomes downloadable (it shows the UTR).
6. Reject → stays out of the ledger; tenant sees the reason and can resubmit (the UTR is freed).

## Setup
1. Supabase SQL Editor → run `supabase/46_upi_utr_screenshot.sql`.
2. Owner: **More → Settings → UPI ID** (the owner's real UPI ID, e.g. `name@okhdfcbank`).
3. Make sure the private storage bucket `payment-screenshots` exists (it is created by `supabase/additional-setup.sql`). Migration 46 limits it to JPG/PNG/WebP ≤ 5 MB.
4. Keep `NEXT_PUBLIC_CASHFREE_ENABLED=false` (default). The Cashfree code stays in the repo but is off.
5. Redeploy the web app; for the Android app run `npx cap sync android` only if you changed native files (this feature is web-only; `upi://` links use the existing `<queries>` entry).

## What the database enforces (RLS + constraints)
| Rule | How |
|---|---|
| Duplicate UTR blocked | unique index `payments_utr_active_uidx` (UTR normalised to UPPERCASE, no spaces; rejected claims free the UTR) + early check `utr_already_used()` |
| UTR format | CHECK `^[A-Z0-9]{12,22}$` |
| Tenant can only create a PENDING claim for themselves in their own property | policy `Tenants submit own paid claims` (`approval_status='pending_approval'`, tenant owns `tenant_id`, `property_id` matches) |
| UPI claim must have UTR + screenshot under `<property>/<tenant>/…` | same policy |
| Tenant can never approve / reject / edit | there is **no** UPDATE/DELETE policy for tenants on `payments` |
| Owner sees & decides only their own PG's payments | existing `owns_property(property_id)` select/update policies (unchanged) |
| Screenshots private | bucket private; upload only to own folder; read only by that property's owner + that tenant (signed URL, 5 min) |
| Rent PAID only after approval | ledger sums `approval_status = 'approved'` rows only; approving is the only way a claim becomes approved |

### Quick RLS checks (SQL editor, replace UUIDs)
```sql
-- A tenant must NOT be able to self-approve:
set local role authenticated; set local request.jwt.claims = '{"sub":"<tenant_auth_uuid>"}';
insert into payments (tenant_id, property_id, type, total_due, amount_received, method, approval_status, submitted_by_tenant, payment_date)
values ('<tenant_id>','<property_id>','rent',1000,1000,'cash','approved',true,current_date);   -- must fail (RLS)
update payments set approval_status='approved' where id='<own pending payment id>';           -- must affect 0 rows
-- An owner must NOT see another owner's payments:
set local request.jwt.claims = '{"sub":"<other_owner_uuid>"}';
select count(*) from payments where property_id='<not_their_property_id>';                    -- 0
```

## Test checklist
- Pay rent with QR/UPI, submit UTR + screenshot → row is pending, ledger unchanged, dashboard shows it under *Payment requests*.
- Submit the same UTR again (even from another tenant) → "already submitted".
- Owner opens it, sees UTR + screenshot, taps Approve → tenant's month becomes PAID, receipt downloads with UTR.
- Reject with a reason → tenant sees "Rejected — Reason: …"; the same UTR can be corrected and resubmitted.
- Log in as another owner → cannot see/approve this payment; tenant B cannot open tenant A's screenshot.

## AI screenshot check (free, on-device)
- **Tenant:** after choosing the screenshot, the phone reads it (Tesseract OCR, no paid API, no upload to any AI service). It pre-fills the UTR if empty, warns if the typed UTR is not in the screenshot (and offers the one it sees), and flags a FAILED-payment screenshot.
- **Owner:** in the payment's detail sheet tap **Run check** → ticks for *UTR found*, *amount matches*, *paid to your UPI ID/name*, *shows successful payment*.
- **Same screenshot reuse is blocked** (SHA-256 of the file, unique index from `supabase/47_screenshot_hash.sql`).
- It is **advisory only**: OCR cannot prove money arrived or detect an edited image, and nothing is ever auto-approved. The owner must still match the UTR in their bank/UPI app and press Approve.
- First use downloads ~10 MB of OCR data from a CDN (cached afterwards); needs internet. Run `supabase/47_screenshot_hash.sql` after 46.
- For higher accuracy later you could swap the OCR for a vision model (e.g. Claude) in a Supabase Edge Function — that is a paid API, so it is not used here.
