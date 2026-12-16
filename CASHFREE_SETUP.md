# Cashfree online rent payments — setup & test guide

Flow (all money decisions happen on the server):

```
Tenant taps "Pay online"
  → Edge Function create-cashfree-order   (recomputes the amount from the DB, creates the Cashfree order, returns payment_session_id)
  → Cashfree checkout popup (UPI / card / net banking)
  → Cashfree webhook  → Edge Function cashfree-webhook   (HMAC-verified)  ┐
  → app calls          → Edge Function verify-cashfree-payment            ├→ reconcileOrder(): asks Cashfree's API for the
                                                                          ┘   order + payments, then finalize_gateway_payment() (atomic SQL)
  → payments row inserted as approved  → rent ledger, owner dashboard, receipts, history all update
```
Rent is marked PAID **only** by `finalize_gateway_payment()` after Cashfree's API confirms `order_status = PAID`, a `SUCCESS` payment, and the same amount/currency we created.

## 1. Database
Supabase → SQL Editor → run `supabase/45_cashfree_payments.sql` (idempotent).
Adds: `payment_orders`, `payment_webhook_events`, gateway columns + unique indexes on `payments`, `finalize_gateway_payment()`, realtime on `payments`, and the `'online'` payment method.

## 2. Cashfree sandbox keys
Cashfree Dashboard → switch to **Test/Sandbox** → Developers → API Keys → copy *App ID* and *Secret Key*.

## 3. Supabase Edge Function secrets (backend only — never in the app/Vercel public vars)
```bash
supabase login
supabase link --project-ref <YOUR_PROJECT_REF>
supabase secrets set \
  CASHFREE_APP_ID=<sandbox app id> \
  CASHFREE_SECRET_KEY=<sandbox secret key> \
  CASHFREE_ENV=sandbox \
  APP_BASE_URL=https://<your-vercel-domain>
```
(`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` are injected automatically.)
Optional: `CASHFREE_API_VERSION` (default `2025-01-01`).

## 4. Deploy the functions
```bash
supabase functions deploy create-cashfree-order
supabase functions deploy verify-cashfree-payment
supabase functions deploy cashfree-webhook --no-verify-jwt
```

## 5. Webhook in Cashfree
Dashboard → Developers → Webhooks → Add endpoint:
`https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/cashfree-webhook`
Select **Payment** events (success / failed / user dropped). The order also carries this as `notify_url`.

## 6. Frontend env (Vercel + local `.env.local`)
```
NEXT_PUBLIC_CASHFREE_ENABLED=true
NEXT_PUBLIC_CASHFREE_ENV=sandbox
```
Redeploy. With `ENABLED` unset/false the app behaves exactly as before (manual "I've paid" flow only).

## 7. Test (sandbox)
- UPI: use UPI ID `testsuccess@gocash` (success) or `testfailure@gocash` (failure).
- Cards/net banking: use Cashfree's sandbox test cards/banks from https://www.cashfree.com/docs/payments/online/resources/sandbox-testing (or the checkout page's test options).
- Verify: tenant sees "Payment received", ledger shows the month as paid, owner dashboard toast "Online payment received" + numbers move, receipt PDF shows the Order ID, `select * from payment_orders order by created_at desc;` shows `status = 'paid'`.
- Duplicate protection: tap "Pay online" twice / reopen → the same open order is reused; after payment a second order for the same month is refused ("No rent is due").
- Webhook signature test (should be 200 / 401):
```bash
BODY='{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"does_not_exist"},"payment":{"cf_payment_id":1,"payment_status":"SUCCESS"}}}'
TS=$(date +%s000)
SIG=$(printf '%s' "$TS$BODY" | openssl dgst -sha256 -hmac "$CASHFREE_SECRET_KEY" -binary | base64)
curl -i -X POST https://<ref>.supabase.co/functions/v1/cashfree-webhook \
  -H "x-webhook-timestamp: $TS" -H "x-webhook-signature: $SIG" -H "content-type: application/json" -d "$BODY"   # 200
curl -i -X POST https://<ref>.supabase.co/functions/v1/cashfree-webhook -H "x-webhook-signature: bad" -d "$BODY"  # 401
```

## 8. Android app
UPI apps are detected through the `<queries>` entry added to `AndroidManifest.xml`. Test a real UPI intent on a physical phone with the sandbox (use Cashfree's test UPI flow), because emulators have no UPI apps. Run `npx cap sync android` after pulling these changes.

## 9. Go live checklist
1. Complete Cashfree KYC and get **production** keys.
2. **Whitelist your domain** in Cashfree (required for the JS checkout in production).
3. `supabase secrets set CASHFREE_ENV=production CASHFREE_APP_ID=<prod id> CASHFREE_SECRET_KEY=<prod secret>`; Vercel `NEXT_PUBLIC_CASHFREE_ENV=production`.
4. Add the production webhook URL in the Cashfree **production** dashboard.
5. Settlement goes to the single bank account registered with Cashfree (the platform account). Splitting to each PG owner needs Cashfree *Easy Split* / vendor onboarding — not included here.

## Security notes
- Amount is computed server-side (`_shared/ledger.ts`, a port of `src/lib/utils`); the browser's amount is only a display value and a mismatch aborts.
- API secret stays in Supabase secrets; the browser only ever receives a short-lived `payment_session_id`.
- Webhook: HMAC-SHA256 over `timestamp + rawBody` with the secret, constant-time compare, then re-verified against Cashfree's API (a forged/replayed webhook cannot mark anything paid).
- Idempotency: unique indexes on `payments(gateway_order_id)` and `payments(gateway_payment_id)` + row lock inside `finalize_gateway_payment()`; webhook events de-duplicated in `payment_webhook_events`.
- One open order per tenant/bill (partial unique index); 30-minute order expiry; 8-orders-per-10-minutes rate limit; tenants cannot insert gateway fields (RLS).
- Edge cases to know: if the owner records a cash payment for the same month while an online order is open, the online payment is still credited (money was received) and appears as an overpayment you can refund from the Cashfree dashboard. A second `SUCCESS` on the same order is logged in `payment_webhook_events` (`DUPLICATE_SUCCESS`).
- `_shared/ledger.ts` must stay in sync with `src/lib/utils/index.ts` if the rent rules change.
