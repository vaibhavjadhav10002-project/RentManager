-- ============================================================================
-- 46: Free UPI payments — UTR + screenshot proof, duplicate-UTR block, hardened RLS
-- Run in Supabase Dashboard -> SQL Editor. Additive & idempotent.
-- Works with or without migration 45 (Cashfree): shared columns are added here too.
-- ============================================================================

-- 1. New columns (all nullable → existing rows/flows untouched)
alter table payments add column if not exists utr text;                    -- UPI transaction reference (UTR / RRN)
alter table payments add column if not exists rejection_reason text;       -- owner's reason when rejecting
alter table payments add column if not exists decided_at timestamptz;      -- when the owner approved/rejected
alter table payments add column if not exists decided_by uuid references profiles(id) on delete set null;
-- gateway columns are also created by migration 45; harmless if they already exist
alter table payments add column if not exists gateway text;
alter table payments add column if not exists gateway_order_id text;
alter table payments add column if not exists gateway_payment_id text;
-- screenshot_url already exists (stores the Storage object PATH inside bucket 'payment-screenshots')

-- 2. UTR format (12–22 letters/digits, stored UPPERCASE by the trigger below)
alter table payments drop constraint if exists payments_utr_format;
alter table payments add constraint payments_utr_format check (utr is null or utr ~ '^[A-Z0-9]{12,22}$');

-- 3. DUPLICATE UTR PREVENTION — enforced by the database itself.
--    A UTR can be used once while pending or approved. A rejected submission frees it
--    so a tenant can correct a genuine mistake.
create unique index if not exists payments_utr_active_uidx
  on payments (utr) where utr is not null and approval_status <> 'rejected';

-- 4. Normalise UTR, copy it to reference_number (used on receipts), stamp who decided.
create or replace function payments_prepare() returns trigger
language plpgsql as $$
begin
  if new.utr is not null then
    new.utr := upper(regexp_replace(btrim(new.utr), '\s+', '', 'g'));
    if new.reference_number is null or btrim(new.reference_number) = '' then
      new.reference_number := new.utr;
    end if;
  end if;
  if tg_op = 'UPDATE' and new.approval_status is distinct from old.approval_status
     and new.approval_status in ('approved', 'rejected') then
    new.decided_at := now();
    new.decided_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists payments_prepare_trg on payments;
create trigger payments_prepare_trg before insert or update on payments
  for each row execute function payments_prepare();

-- 5. Early duplicate check for the UI (returns only true/false, never row data).
create or replace function utr_already_used(p_utr text) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from payments
    where utr = upper(regexp_replace(btrim(p_utr), '\s+', '', 'g'))
      and approval_status <> 'rejected'
  );
$$;
revoke all on function utr_already_used(text) from public, anon;
grant execute on function utr_already_used(text) to authenticated;

-- 6. RLS: a tenant may only INSERT a PENDING claim for THEMSELVES, in THEIR property,
--    and a UPI claim must carry a UTR + a screenshot stored under their own folder.
--    They can never insert approved/rejected rows, set decision fields, or fake gateway fields.
drop policy if exists "Tenants submit own paid claims" on payments;
create policy "Tenants submit own paid claims" on payments for insert
  with check (
    submitted_by_tenant = true
    and approval_status = 'pending_approval'
    and gateway is null and gateway_order_id is null and gateway_payment_id is null
    and decided_at is null and decided_by is null and rejection_reason is null
    and exists (
      select 1 from tenants t
      where t.id = payments.tenant_id and t.auth_user_id = auth.uid() and t.property_id = payments.property_id
    )
    and (
      method <> 'upi'
      or (
        utr is not null
        and screenshot_url is not null
        and screenshot_url like (property_id::text || '/' || tenant_id::text || '/%')
      )
    )
  );
-- (Existing policies are unchanged: owners/collectors see & decide payments of THEIR properties only
--  via owns_property(property_id); tenants only SELECT their own rows; nobody else can read them.)

-- 7. Screenshot storage: tenant may upload only into <their property>/<their tenant id>/…;
--    image types only, max 5 MB. Reading stays limited to that property's owner + that tenant.
drop policy if exists "payment_screenshots_insert" on storage.objects;
create policy "payment_screenshots_insert" on storage.objects for insert
  with check (
    bucket_id = 'payment-screenshots'
    and (
      owns_property_from_path(name)
      or exists (
        select 1 from tenants t
        where t.auth_user_id = auth.uid()
          and t.status = 'active'
          and t.id::text = (string_to_array(name, '/'))[2]
          and t.property_id::text = (string_to_array(name, '/'))[1]
      )
    )
  );
update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'payment-screenshots';

-- 8. Live updates on the owner screens (safe if already added).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.payments;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
