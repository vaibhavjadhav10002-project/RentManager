-- ============================================================================
-- 45: Cashfree online rent payments
-- Run in Supabase Dashboard -> SQL Editor. Idempotent / additive only:
-- no existing column, policy behaviour or row is changed except the tenant
-- "paid claim" INSERT policy, which is tightened so a tenant can never write
-- gateway fields themselves (only the server can).
-- ============================================================================

-- 1. New payment method for card / net-banking / wallet payments (UPI payments
--    reuse the existing 'upi' value so every report keeps working).
alter type payment_method add value if not exists 'online';

-- 2. Gateway columns on payments (all nullable → existing rows untouched).
alter table payments add column if not exists gateway text;
alter table payments add column if not exists gateway_order_id text;
alter table payments add column if not exists gateway_payment_id text;

-- One payments row per gateway order and per gateway payment, enforced by the
-- database itself → webhook + verify racing each other can never double-credit.
create unique index if not exists payments_gateway_order_uidx
  on payments (gateway_order_id) where gateway_order_id is not null;
create unique index if not exists payments_gateway_payment_uidx
  on payments (gateway_payment_id) where gateway_payment_id is not null;

-- 3. Tenants can't forge gateway fields on their own manual claims.
drop policy if exists "Tenants submit own paid claims" on payments;
create policy "Tenants submit own paid claims" on payments for insert
  with check (
    submitted_by_tenant = true
    and approval_status = 'pending_approval'
    and gateway is null and gateway_order_id is null and gateway_payment_id is null
    and tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

-- 4. Gateway orders (written ONLY by Edge Functions using the service role).
create table if not exists payment_orders (
  id              uuid primary key default uuid_generate_v4(),
  order_id        text not null unique,                 -- our id, also sent to Cashfree
  provider        text not null default 'cashfree',
  environment     text not null default 'sandbox',
  tenant_id       uuid not null references tenants(id) on delete cascade,
  property_id     uuid not null references properties(id) on delete cascade,
  kind            text not null check (kind in ('rent','deposit')),
  for_month       text,
  amount          numeric(10,2) not null check (amount > 0),
  late_fee_amount numeric(10,2) not null default 0,
  currency        text not null default 'INR',
  status          text not null default 'created'
                  check (status in ('created','paid','failed','expired','cancelled','amount_mismatch')),
  cf_payment_id   text,
  payment_group   text,
  bank_reference  text,
  failure_reason  text,
  payment_id      uuid references payments(id) on delete set null,
  expires_at      timestamptz not null,
  paid_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Duplicate-payment guard: at most ONE open order per tenant + kind + month.
create unique index if not exists payment_orders_one_open_uidx
  on payment_orders (tenant_id, kind, coalesce(for_month, ''))
  where status = 'created';
create index if not exists payment_orders_tenant_idx on payment_orders (tenant_id, created_at desc);
create index if not exists payment_orders_property_idx on payment_orders (property_id, created_at desc);

alter table payment_orders enable row level security;
drop policy if exists "View own gateway orders" on payment_orders;
create policy "View own gateway orders" on payment_orders for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );
-- (no insert/update/delete policies on purpose → only the service role can write)

-- 5. Webhook event log + idempotency (service role only; RLS on, no policies).
create table if not exists payment_webhook_events (
  id            uuid primary key default uuid_generate_v4(),
  dedupe_key    text not null unique,
  event_type    text,
  order_id      text,
  cf_payment_id text,
  payload       jsonb,
  processed_at  timestamptz,
  error         text,
  created_at    timestamptz not null default now()
);
alter table payment_webhook_events enable row level security;

-- 6. Atomic "mark as paid" — the ONLY place a gateway payment becomes PAID.
--    Called by Edge Functions after they verified the payment with Cashfree's API.
create or replace function finalize_gateway_payment(
  p_order_id text, p_cf_payment_id text, p_paid_amount numeric, p_currency text,
  p_payment_group text, p_bank_reference text, p_paid_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o payment_orders%rowtype;
  v_pid uuid;
  v_method payment_method;
begin
  select * into o from payment_orders where order_id = p_order_id for update;
  if not found then
    return jsonb_build_object('result', 'order_not_found');
  end if;

  if o.status = 'paid' then
    return jsonb_build_object('result', 'already_paid', 'payment_id', o.payment_id);
  end if;

  if p_currency is distinct from o.currency or round(p_paid_amount, 2) <> round(o.amount, 2) then
    update payment_orders
       set status = 'amount_mismatch', cf_payment_id = p_cf_payment_id, updated_at = now(),
           failure_reason = format('Gateway reported %s %s, expected %s %s', p_paid_amount, p_currency, o.amount, o.currency)
     where id = o.id;
    return jsonb_build_object('result', 'amount_mismatch');
  end if;

  v_method := (case when lower(coalesce(p_payment_group, '')) = 'upi' then 'upi' else 'online' end)::payment_method;

  insert into payments (
    tenant_id, property_id, type, for_month, total_due, amount_received, method,
    approval_status, submitted_by_tenant, payment_date, late_fee_amount,
    reference_number, tenant_note, gateway, gateway_order_id, gateway_payment_id
  ) values (
    o.tenant_id, o.property_id, o.kind::payment_type, o.for_month, o.amount, o.amount, v_method,
    'approved', false, (coalesce(p_paid_at, now()) at time zone 'Asia/Kolkata')::date, o.late_fee_amount,
    coalesce(nullif(p_bank_reference, ''), p_cf_payment_id), 'Paid online via Cashfree',
    'cashfree', o.order_id, p_cf_payment_id
  ) returning id into v_pid;

  -- Same side effect the owner's manual approvePayment() applies for deposits.
  if o.kind = 'deposit' then
    update tenants set deposit_paid = coalesce(deposit_paid, 0) + o.amount where id = o.tenant_id;
  end if;

  update payment_orders
     set status = 'paid', cf_payment_id = p_cf_payment_id, payment_group = p_payment_group,
         bank_reference = p_bank_reference, paid_at = coalesce(p_paid_at, now()),
         payment_id = v_pid, failure_reason = null, updated_at = now()
   where id = o.id;

  return jsonb_build_object('result', 'paid', 'payment_id', v_pid);
end;
$$;

revoke all on function finalize_gateway_payment(text, text, numeric, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function finalize_gateway_payment(text, text, numeric, text, text, text, timestamptz) to service_role;

-- 7. Live updates for the owner dashboard / payments screens.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.payments;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
