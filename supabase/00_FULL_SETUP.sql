-- RENTIVO: COMPLETE DATABASE SETUP (one file)
-- Only for a NEW, EMPTY Supabase project. Paste in SQL Editor and Run once.
-- On a database that already has the app tables it stops without changing anything.

begin;

do $guard$ begin
  if to_regclass('public.tenants') is not null or to_regclass('public.profiles') is not null then
    raise exception 'Tables already exist. This setup file is only for an empty project. Nothing was changed.';
  end if;
end $guard$;


-- >>>>>>>>>> 01_schema_reset.sql >>>>>>>>>>

-- ============================================================================
-- PG MANAGEMENT SAAS — SCHEMA (SAFE RESET + CREATE)
-- Run this ENTIRE file in Supabase Dashboard → SQL Editor → New Query → Run
-- Safe to run even if a previous attempt partially failed — it drops
-- anything that might already exist before recreating everything fresh.
-- ============================================================================

-- ---- 0. CLEAN SLATE (drops nothing in auth.users — only this app's tables) ----



create extension if not exists "uuid-ossp";

-- ============================================================================
-- 1. PROFILES
-- ============================================================================
create type user_role as enum ('super_admin', 'pg_owner', 'tenant');

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role user_role not null default 'pg_owner',
  full_name text not null,
  phone text,
  email text,
  is_active boolean default true,
  created_at timestamptz default now()
);

-- ============================================================================
-- 2. PROPERTIES
-- ============================================================================
create table properties (
  id uuid primary key default uuid_generate_v4(),
  owner_id uuid not null references profiles(id) on delete cascade,
  name text not null,
  address text,
  city text,
  state text default 'Karnataka',
  qr_slug text unique not null,
  bank_account_name text,
  bank_account_number text,
  bank_ifsc text,
  upi_id text,
  created_at timestamptz default now()
);

-- ============================================================================
-- 3. ROOMS
-- ============================================================================
create table rooms (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  room_number text not null,
  floor int default 1,
  sharing_type text not null,
  total_beds int not null,
  monthly_rent numeric(10,2) not null,
  notes text,
  photo_urls text[],
  created_at timestamptz default now(),
  unique(property_id, room_number)
);

-- ============================================================================
-- 4. TENANTS
-- ============================================================================
create type tenant_status as enum ('active', 'leaving', 'left', 'pending_approval');
create type kyc_status as enum ('pending', 'verified', 'rejected');

create table tenants (
  id uuid primary key default uuid_generate_v4(),
  auth_user_id uuid references auth.users(id) on delete set null,
  property_id uuid not null references properties(id) on delete cascade,
  room_id uuid references rooms(id) on delete set null,
  bed_label text,
  name text not null,
  phone text not null,
  email text,
  emergency_contact text,
  photo_url text,
  aadhaar_url text,
  aadhaar_status kyc_status default 'pending',
  pan_url text,
  pan_status kyc_status default 'pending',
  agreement_url text,
  notice_period_days int default 30,
  joining_date date not null,
  leaving_date date,
  monthly_rent numeric(10,2) not null,
  deposit_amount numeric(10,2) not null default 0,
  deposit_paid numeric(10,2) not null default 0,
  deposit_refunded numeric(10,2) not null default 0,
  deposit_refund_date date,
  deposit_deduction_notes text,
  rent_paid_at_joining numeric(10,2) not null default 0,
  status tenant_status not null default 'pending_approval',
  submitted_via text default 'owner_added',
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  created_at timestamptz default now()
);

-- ============================================================================
-- 5. COLLECTORS
-- ============================================================================
create table collectors (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null,
  created_at timestamptz default now()
);

-- ============================================================================
-- 6. PAYMENTS
-- ============================================================================
create type payment_type as enum ('rent', 'deposit', 'advance');
create type payment_method as enum ('upi', 'cash', 'bank_transfer');
create type payment_approval_status as enum ('approved', 'pending_approval', 'rejected');

create table payments (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  property_id uuid not null references properties(id) on delete cascade,
  type payment_type not null default 'rent',
  for_month text,
  total_due numeric(10,2) not null,
  amount_received numeric(10,2) not null,
  method payment_method,
  collected_by uuid references collectors(id),
  approval_status payment_approval_status not null default 'approved',
  submitted_by_tenant boolean default false,
  tenant_note text,
  screenshot_url text,
  payment_date date not null default current_date,
  created_at timestamptz default now()
);

-- ============================================================================
-- 7. COMPLAINTS
-- ============================================================================
create type complaint_priority as enum ('low', 'medium', 'high');
create type complaint_status as enum ('open', 'in_progress', 'resolved');

create table complaints (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid references tenants(id) on delete set null,
  room_id uuid references rooms(id) on delete set null,
  issue_type text not null,
  description text,
  priority complaint_priority default 'medium',
  status complaint_status default 'open',
  assigned_to text,
  attachment_url text,
  resolved_at timestamptz,
  created_at timestamptz default now()
);

-- ============================================================================
-- 8. EXPENSES
-- ============================================================================
create table expenses (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  category text not null,
  amount numeric(10,2) not null,
  notes text,
  expense_date date not null default current_date,
  created_at timestamptz default now()
);

-- ============================================================================
-- 9. INDEXES
-- ============================================================================
create index idx_rooms_property on rooms(property_id);
create index idx_tenants_property on tenants(property_id);
create index idx_payments_property on payments(property_id);
create index idx_payments_tenant on payments(tenant_id);
create index idx_complaints_property on complaints(property_id);
create index idx_expenses_property on expenses(property_id);
create index idx_properties_owner on properties(owner_id);

-- ============================================================================
-- 10. ROW LEVEL SECURITY
-- ============================================================================
alter table profiles enable row level security;
alter table properties enable row level security;
alter table rooms enable row level security;
alter table tenants enable row level security;
alter table collectors enable row level security;
alter table payments enable row level security;
alter table complaints enable row level security;
alter table expenses enable row level security;

create or replace function get_my_role() returns user_role as $$
  select role from profiles where id = auth.uid();
$$ language sql security definer stable;

create or replace function owns_property(prop_id uuid) returns boolean as $$
  select exists (
    select 1 from properties
    where id = prop_id and owner_id = auth.uid()
  );
$$ language sql security definer stable;

create or replace function tenant_belongs_to_property(prop_id uuid) returns boolean as $$
  select exists (
    select 1 from tenants
    where property_id = prop_id and auth_user_id = auth.uid()
  );
$$ language sql security definer stable;

-- ---- PROFILES policies ----
drop policy if exists "Super admin sees all profiles" on profiles;
create policy "Super admin sees all profiles" on profiles for select
  using (get_my_role() = 'super_admin' or id = auth.uid());
drop policy if exists "Users update own profile" on profiles;
create policy "Users update own profile" on profiles for update
  using (id = auth.uid());
drop policy if exists "Super admin creates profiles" on profiles;
create policy "Super admin creates profiles" on profiles for insert
  with check (get_my_role() = 'super_admin' or id = auth.uid());

-- ---- PROPERTIES policies ----
drop policy if exists "Super admin sees all properties" on properties;
create policy "Super admin sees all properties" on properties for select
  using (get_my_role() = 'super_admin' or owner_id = auth.uid() or tenant_belongs_to_property(id));
drop policy if exists "Owners manage own properties" on properties;
create policy "Owners manage own properties" on properties for insert
  with check (owner_id = auth.uid() or get_my_role() = 'super_admin');
drop policy if exists "Owners update own properties" on properties;
create policy "Owners update own properties" on properties for update
  using (owner_id = auth.uid() or get_my_role() = 'super_admin');
drop policy if exists "Owners delete own properties" on properties;
create policy "Owners delete own properties" on properties for delete
  using (owner_id = auth.uid() or get_my_role() = 'super_admin');

-- ---- ROOMS policies ----
drop policy if exists "View rooms of own/all properties" on rooms;
create policy "View rooms of own/all properties" on rooms for select
  using (get_my_role() = 'super_admin' or owns_property(property_id) or tenant_belongs_to_property(property_id));
drop policy if exists "Manage rooms of own properties" on rooms;
create policy "Manage rooms of own properties" on rooms for insert
  with check (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Update rooms of own properties" on rooms;
create policy "Update rooms of own properties" on rooms for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Delete rooms of own properties" on rooms;
create policy "Delete rooms of own properties" on rooms for delete
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- ---- TENANTS policies ----
drop policy if exists "View tenants of own properties or self" on tenants;
create policy "View tenants of own properties or self" on tenants for select
  using (get_my_role() = 'super_admin' or owns_property(property_id) or auth_user_id = auth.uid());
drop policy if exists "Owners add tenants" on tenants;
create policy "Owners add tenants" on tenants for insert
  with check (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Owners update tenants" on tenants;
create policy "Owners update tenants" on tenants for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Owners delete tenants" on tenants;
create policy "Owners delete tenants" on tenants for delete
  using (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Public can submit pending tenant requests" on tenants;
create policy "Public can submit pending tenant requests" on tenants for insert
  with check (status = 'pending_approval' and submitted_via = 'qr_link');

drop policy if exists "Public can submit initial payment with QR join" on payments;
create policy "Public can submit initial payment with QR join" on payments for insert
  with check (
    submitted_by_tenant = true
    and approval_status = 'pending_approval'
    and tenant_id in (select id from tenants where status = 'pending_approval' and submitted_via = 'qr_link')
  );

-- ---- COLLECTORS policies ----
drop policy if exists "View collectors of own properties" on collectors;
create policy "View collectors of own properties" on collectors for select
  using (get_my_role() = 'super_admin' or owns_property(property_id) or tenant_belongs_to_property(property_id));
drop policy if exists "Manage collectors of own properties" on collectors;
create policy "Manage collectors of own properties" on collectors for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- ---- PAYMENTS policies ----
drop policy if exists "View payments of own properties or self" on payments;
create policy "View payments of own properties or self" on payments for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );
drop policy if exists "Owners record payments" on payments;
create policy "Owners record payments" on payments for insert
  with check (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Tenants submit own paid claims" on payments;
create policy "Tenants submit own paid claims" on payments for insert
  with check (
    submitted_by_tenant = true
    and tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );
drop policy if exists "Owners update payments (approve/reject)" on payments;
create policy "Owners update payments (approve/reject)" on payments for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- ---- COMPLAINTS policies ----
drop policy if exists "View complaints of own properties or self" on complaints;
create policy "View complaints of own properties or self" on complaints for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );
drop policy if exists "Owners and tenants create complaints" on complaints;
create policy "Owners and tenants create complaints" on complaints for insert
  with check (
    owns_property(property_id) or get_my_role() = 'super_admin'
    or tenant_belongs_to_property(property_id)
  );
drop policy if exists "Owners update complaints" on complaints;
create policy "Owners update complaints" on complaints for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- ---- EXPENSES policies ----
drop policy if exists "View expenses of own properties" on expenses;
create policy "View expenses of own properties" on expenses for select
  using (get_my_role() = 'super_admin' or owns_property(property_id));
drop policy if exists "Owners manage expenses" on expenses;
create policy "Owners manage expenses" on expenses for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- ============================================================================
-- 11. AUTO-CREATE PROFILE ON SIGNUP (trigger)
-- ============================================================================
create or replace function handle_new_user() returns trigger as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', 'New User'),
    new.email,
    coalesce((new.raw_user_meta_data->>'role')::user_role, 'pg_owner')
  );
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- ============================================================================
-- 12. PREVENT SELF PRIVILEGE ESCALATION (trigger)
-- Blocks a non-super-admin from changing their own `role` or `is_active`
-- even though they're otherwise allowed to update their own profile row.
-- ============================================================================
create or replace function prevent_profile_privilege_escalation() returns trigger as $$
begin
  if new.role is distinct from old.role and get_my_role() <> 'super_admin' then
    raise exception 'You are not allowed to change your own role';
  end if;
  if new.is_active is distinct from old.is_active and get_my_role() <> 'super_admin' then
    raise exception 'You are not allowed to change your own active status';
  end if;
  return new;
end;
$$ language plpgsql security definer;

create trigger trg_prevent_profile_privilege_escalation
  before update on profiles
  for each row execute function prevent_profile_privilege_escalation();

-- ============================================================================
-- DONE — schema created successfully
-- ============================================================================


-- >>>>>>>>>> additional-setup.sql (storage only) >>>>>>>>>>

-- ============================================================================
-- ADDITIONAL SETUP — run this AFTER schema.sql
-- Covers: Storage buckets (file uploads) + Auto monthly rent generation
-- ============================================================================

-- ============================================================================
-- 1. STORAGE BUCKETS
-- ============================================================================
-- Run this in SQL Editor. It creates buckets for tenant documents, room photos,
-- payment screenshots, and agreements. All are private by default — access is
-- controlled by the RLS policies below (same owner/tenant scoping as the DB).

insert into storage.buckets (id, name, public)
values
  ('tenant-documents', 'tenant-documents', false),
  ('room-photos', 'room-photos', false),
  ('payment-screenshots', 'payment-screenshots', false),
  ('agreements', 'agreements', false)
on conflict (id) do nothing;

-- ---- Storage RLS policies ----
-- Path convention used by the app: <property_id>/<tenant_id or room_id>/<filename>
-- This lets us reuse the same owns_property() / tenant_belongs_to_property()
-- helper functions from schema.sql by extracting the property_id from the path.

create or replace function owns_property_from_path(object_path text) returns boolean as $$
  select owns_property((string_to_array(object_path, '/'))[1]::uuid);
$$ language sql security definer stable;

create or replace function tenant_owns_path(object_path text) returns boolean as $$
  select exists (
    select 1 from tenants
    where auth_user_id = auth.uid()
    and id::text = (string_to_array(object_path, '/'))[2]
  );
$$ language sql security definer stable;

-- Tenant documents: owner of the property can read/write, tenant can read/write their own
drop policy if exists "tenant_documents_select" on storage.objects;
create policy "tenant_documents_select" on storage.objects for select
  using (bucket_id = 'tenant-documents' and (owns_property_from_path(name) or tenant_owns_path(name) or get_my_role() = 'super_admin'));
drop policy if exists "tenant_documents_insert" on storage.objects;
create policy "tenant_documents_insert" on storage.objects for insert
  with check (bucket_id = 'tenant-documents' and (owns_property_from_path(name) or tenant_owns_path(name)));
drop policy if exists "tenant_documents_update" on storage.objects;
create policy "tenant_documents_update" on storage.objects for update
  using (bucket_id = 'tenant-documents' and (owns_property_from_path(name) or tenant_owns_path(name)));
drop policy if exists "tenant_documents_delete" on storage.objects;
create policy "tenant_documents_delete" on storage.objects for delete
  using (bucket_id = 'tenant-documents' and (owns_property_from_path(name) or get_my_role() = 'super_admin'));

-- Room photos: owner manages, tenants of that property can view (e.g. before joining via QR — kept private, owner shares link manually)
drop policy if exists "room_photos_select" on storage.objects;
create policy "room_photos_select" on storage.objects for select
  using (bucket_id = 'room-photos' and (owns_property_from_path(name) or tenant_owns_path(name) or get_my_role() = 'super_admin'));
drop policy if exists "room_photos_insert" on storage.objects;
create policy "room_photos_insert" on storage.objects for insert
  with check (bucket_id = 'room-photos' and owns_property_from_path(name));
drop policy if exists "room_photos_delete" on storage.objects;
create policy "room_photos_delete" on storage.objects for delete
  using (bucket_id = 'room-photos' and owns_property_from_path(name));

-- Payment screenshots: tenant uploads their own, owner of property can view
drop policy if exists "payment_screenshots_select" on storage.objects;
create policy "payment_screenshots_select" on storage.objects for select
  using (bucket_id = 'payment-screenshots' and (owns_property_from_path(name) or tenant_owns_path(name) or get_my_role() = 'super_admin'));
drop policy if exists "payment_screenshots_insert" on storage.objects;
create policy "payment_screenshots_insert" on storage.objects for insert
  with check (bucket_id = 'payment-screenshots' and (tenant_owns_path(name) or owns_property_from_path(name)));

-- Agreements: owner uploads/generates, tenant can view/download their own
drop policy if exists "agreements_select" on storage.objects;
create policy "agreements_select" on storage.objects for select
  using (bucket_id = 'agreements' and (owns_property_from_path(name) or tenant_owns_path(name) or get_my_role() = 'super_admin'));
drop policy if exists "agreements_insert" on storage.objects;
create policy "agreements_insert" on storage.objects for insert
  with check (bucket_id = 'agreements' and owns_property_from_path(name));


-- >>>>>>>>>> 04_fix_tenant_login_rpc.sql >>>>>>>>>>

-- ============================================================================
-- FIX: Tenant login creation via app (Add Tenant / Approve Tenant) was
-- calling supabase.auth.signUp() which hits GoTrue's public signup endpoint
-- — same broken path as the Dashboard "Add User" button (500 errors).
--
-- This creates a safe SQL function that inserts directly into auth.users +
-- auth.identities (same reliable technique as 03_manual_create_users.sql),
-- fully bypassing GoTrue's signup endpoint. Only PG Owners / Super Admins
-- can call it (enforced inside the function), and it can ONLY create
-- 'tenant' role logins — it cannot be used to escalate privileges.
--
-- Run this ONCE in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create or replace function create_tenant_login(
  p_phone text,
  p_password text,
  p_full_name text
) returns uuid
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  new_user_id uuid;
  caller_role user_role;
  clean_phone text := regexp_replace(p_phone, '[^0-9]', '', 'g');
  synthetic_email text := clean_phone || '@pgmanager.local';
begin
  if length(clean_phone) < 10 then
    raise exception 'Invalid phone number';
  end if;

  -- only PG owners / super admins may create tenant logins
  select role into caller_role from profiles where id = auth.uid();
  if caller_role is null or caller_role not in ('pg_owner', 'super_admin') then
    raise exception 'Not authorized to create tenant logins';
  end if;

  -- if a login already exists for this phone, just return its id
  select id into new_user_id from auth.users where email = synthetic_email;
  if new_user_id is not null then
    return new_user_id;
  end if;

  new_user_id := gen_random_uuid();

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token,
    email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000',
    new_user_id, 'authenticated', 'authenticated',
    synthetic_email,
    crypt(p_password, gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('full_name', p_full_name, 'role', 'tenant'),
    now(), now(), '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), new_user_id, new_user_id::text,
    jsonb_build_object('sub', new_user_id::text, 'email', synthetic_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  return new_user_id;
end;
$$;

grant execute on function create_tenant_login(text, text, text) to authenticated;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 05_force_password_change.sql >>>>>>>>>>

-- ============================================================================
-- FIRST-TIME LOGIN: force password change for owners, tenants & admin
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

alter table profiles add column if not exists must_change_password boolean not null default true;

-- Since this column is new, ALL existing accounts (including the ones you
-- manually created via SQL, e.g. Pass@123) will now be asked to set a new
-- password on their next login. This is intentional — those were shared/
-- known passwords. If you want a specific account to skip this, run:
--   update profiles set must_change_password = false where email = 'someone@example.com';

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 06_fix_owner_login_rpc.sql >>>>>>>>>>

-- ============================================================================
-- FIX: "Add PG Owner" (Super Admin panel) was calling supabase.auth.signUp()
-- — the same broken GoTrue signup path fixed for tenants in
-- 04_fix_tenant_login_rpc.sql. This creates the equivalent for PG owners.
--
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create or replace function create_owner_login(
  p_email text,
  p_password text,
  p_full_name text,
  p_phone text default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  new_user_id uuid;
  caller_role user_role;
begin
  -- only super admins may create PG owner logins
  select role into caller_role from profiles where id = auth.uid();
  if caller_role is null or caller_role <> 'super_admin' then
    raise exception 'Not authorized to create owner logins';
  end if;

  new_user_id := gen_random_uuid();

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token,
    email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000',
    new_user_id, 'authenticated', 'authenticated',
    p_email,
    crypt(p_password, gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('full_name', p_full_name, 'role', 'pg_owner'),
    now(), now(), '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), new_user_id, new_user_id::text,
    jsonb_build_object('sub', new_user_id::text, 'email', p_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  if p_phone is not null then
    update profiles set phone = p_phone where id = new_user_id;
  end if;

  return new_user_id;
end;
$$;

grant execute on function create_owner_login(text, text, text, text) to authenticated;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 07_critical_security_fix.sql >>>>>>>>>>

-- ============================================================================
-- CRITICAL SECURITY FIX — Privilege escalation via RLS gaps
--
-- ISSUE 1: The "Users update own profile" policy on `profiles` only checked
-- `id = auth.uid()` with no column restriction. Any logged-in tenant or
-- owner could run:
--   supabase.from('profiles').update({ role: 'super_admin' }).eq('id', myId)
-- ...and instantly grant themselves full admin access to every property,
-- owner, and tenant in the system.
--
-- ISSUE 2: The tenants UPDATE policy allowed a tenant to modify their OWN
-- tenant row via `auth_user_id = auth.uid()` with no column restriction —
-- they could set monthly_rent to 0, mark deposit as fully paid, or move
-- themselves to a different room, with no owner approval. The app never
-- legitimately needs this (tenants only ever INSERT into payments/
-- complaints, never UPDATE their own tenants row), so this clause is
-- removed entirely.
--
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- ---- FIX 1: lock down which profile columns a non-admin can change ----
create or replace function prevent_profile_privilege_escalation() returns trigger as $$
begin
  if new.role is distinct from old.role and get_my_role() <> 'super_admin' then
    raise exception 'You are not allowed to change your own role';
  end if;
  if new.is_active is distinct from old.is_active and get_my_role() <> 'super_admin' then
    raise exception 'You are not allowed to change your own active status';
  end if;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_prevent_profile_privilege_escalation on profiles;
create trigger trg_prevent_profile_privilege_escalation
  before update on profiles
  for each row execute function prevent_profile_privilege_escalation();

-- ---- FIX 2: tenants can no longer update their own tenant row ----
drop policy if exists "Owners update tenants, tenants update own row" on tenants;
drop policy if exists "Owners update tenants" on tenants;
create policy "Owners update tenants" on tenants for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 08_deposit_refund_tracking.sql >>>>>>>>>>

-- ============================================================================
-- FIX: Deposit refund/adjustment was never tracked anywhere — tenants table
-- only had deposit_amount and deposit_paid, with no way to record how much
-- (if any) was refunded when a tenant moved out, or deductions made.
--
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

alter table tenants add column if not exists deposit_refunded numeric(10,2) not null default 0;
alter table tenants add column if not exists deposit_refund_date date;
alter table tenants add column if not exists deposit_deduction_notes text;
alter table tenants add column if not exists rent_paid_at_joining numeric(10,2) not null default 0;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 09_CATCH_UP_ALL.sql >>>>>>>>>>

-- ============================================================================
-- COMBINED MIGRATION — run this ONE file to catch up on everything from
-- 05, 06, 07, 08 in one go. Safe to re-run (uses IF NOT EXISTS / OR REPLACE
-- everywhere), so it won't break anything if you've already run some of them.
-- ============================================================================

-- ---- 05: first-login forced password change ----
alter table profiles add column if not exists must_change_password boolean not null default true;

-- ---- 08: deposit refund + rent-paid-at-joining tracking ----
alter table tenants add column if not exists deposit_refunded numeric(10,2) not null default 0;
alter table tenants add column if not exists deposit_refund_date date;
alter table tenants add column if not exists deposit_deduction_notes text;
alter table tenants add column if not exists rent_paid_at_joining numeric(10,2) not null default 0;

-- ---- 09: electricity / utility bills (new) ----
do $$ begin
  create type utility_bill_status as enum ('pending', 'paid', 'pending_approval');
exception when duplicate_object then null; end $$;

create table if not exists utility_bills (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  bill_type text not null default 'Electricity',
  for_month text not null,
  amount numeric(10,2) not null,
  due_date date,
  status utility_bill_status not null default 'pending',
  paid_date date,
  method payment_method,
  submitted_by_tenant boolean default false,
  tenant_note text,
  created_at timestamptz default now()
);

alter table utility_bills enable row level security;
alter table utility_bills add column if not exists tenant_note text;

drop policy if exists "View utility bills of own property or self" on utility_bills;
drop policy if exists "View utility bills of own property or self" on utility_bills;
create policy "View utility bills of own property or self" on utility_bills for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

drop policy if exists "Owners manage utility bills" on utility_bills;
drop policy if exists "Owners manage utility bills" on utility_bills;
create policy "Owners manage utility bills" on utility_bills for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Tenants submit own bill payment claims" on utility_bills;
drop policy if exists "Tenants submit own bill payment claims" on utility_bills;
create policy "Tenants submit own bill payment claims" on utility_bills for update
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()))
  with check (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

create index if not exists idx_utility_bills_property on utility_bills(property_id);
create index if not exists idx_utility_bills_tenant on utility_bills(tenant_id);

-- ---- 06: fix "Add PG Owner" (bypasses broken GoTrue signup) ----
create or replace function create_owner_login(
  p_email text, p_password text, p_full_name text, p_phone text default null
) returns uuid
language plpgsql security definer
set search_path = public, auth, extensions
as $$
declare
  new_user_id uuid;
  caller_role user_role;
begin
  select role into caller_role from profiles where id = auth.uid();
  if caller_role is null or caller_role <> 'super_admin' then
    raise exception 'Not authorized to create owner logins';
  end if;
  new_user_id := gen_random_uuid();
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token,
    email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', new_user_id, 'authenticated', 'authenticated',
    p_email, crypt(p_password, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('full_name', p_full_name, 'role', 'pg_owner'),
    now(), now(), '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), new_user_id, new_user_id::text,
    jsonb_build_object('sub', new_user_id::text, 'email', p_email, 'email_verified', true),
    'email', now(), now(), now());
  if p_phone is not null then update profiles set phone = p_phone where id = new_user_id; end if;
  return new_user_id;
end;
$$;
grant execute on function create_owner_login(text, text, text, text) to authenticated;

-- ---- 07: CRITICAL security fix — privilege escalation ----
create or replace function prevent_profile_privilege_escalation() returns trigger as $$
begin
  if new.role is distinct from old.role and get_my_role() <> 'super_admin' then
    raise exception 'You are not allowed to change your own role';
  end if;
  if new.is_active is distinct from old.is_active and get_my_role() <> 'super_admin' then
    raise exception 'You are not allowed to change your own active status';
  end if;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_prevent_profile_privilege_escalation on profiles;
create trigger trg_prevent_profile_privilege_escalation
  before update on profiles for each row execute function prevent_profile_privilege_escalation();

drop policy if exists "Owners update tenants, tenants update own row" on tenants;
drop policy if exists "Owners update tenants" on tenants;
drop policy if exists "Owners update tenants" on tenants;
create policy "Owners update tenants" on tenants for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- ---- 10: allow anonymous QR-join submissions to also record their initial
-- rent-paid-at-joining payment claim (previously only the tenant row itself
-- could be inserted anonymously; the payment record was silently blocked
-- by RLS, so "rent paid at joining" never reduced pending rent) ----
drop policy if exists "Public can submit initial payment with QR join" on payments;
drop policy if exists "Public can submit initial payment with QR join" on payments;
create policy "Public can submit initial payment with QR join" on payments for insert
  with check (
    submitted_by_tenant = true
    and approval_status = 'pending_approval'
    and tenant_id in (select id from tenants where status = 'pending_approval' and submitted_via = 'qr_link')
  );

-- ============================================================================
-- DONE — you're now fully caught up
-- ============================================================================


-- >>>>>>>>>> 10_pg_agreements.sql >>>>>>>>>>

-- ============================================================================
-- PG RENTAL AGREEMENT SYSTEM
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create type agreement_status as enum ('pending', 'signed', 'active', 'expired');

create table if not exists agreements (
  id uuid primary key default uuid_generate_v4(),
  agreement_number text unique not null,
  tenant_id uuid references tenants(id) on delete cascade,
  property_id uuid not null references properties(id) on delete cascade,
  room_id uuid references rooms(id) on delete set null,

  start_date date not null,
  end_date date not null,
  duration_months int not null default 11,
  rent_cycle text not null default 'Monthly',

  monthly_rent numeric(10,2) not null,
  security_deposit numeric(10,2) not null default 0,
  electricity_charges text not null default 'As per meter reading',
  maintenance_charges numeric(10,2) not null default 0,
  other_charges numeric(10,2) not null default 0,
  other_charges_note text,
  due_day int not null default 5,
  late_fee_policy text not null default '₹50 per day after the due date',

  government_id text,
  terms_version text not null default 'v1.0',

  tenant_accepted boolean not null default false,
  tenant_signature text,
  tenant_signed_name text,
  tenant_signed_at timestamptz,

  owner_signature text,
  owner_signed_name text,
  owner_signed_at timestamptz,

  status agreement_status not null default 'pending',
  created_at timestamptz default now()
);

alter table agreements enable row level security;

-- Owners see/manage agreements for their own properties
drop policy if exists "Owners manage agreements" on agreements;
drop policy if exists "Owners manage agreements" on agreements;
create policy "Owners manage agreements" on agreements for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- Tenants can view their own agreement
drop policy if exists "Tenants view own agreement" on agreements;
drop policy if exists "Tenants view own agreement" on agreements;
create policy "Tenants view own agreement" on agreements for select
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

-- Anonymous QR-join submissions can create their own agreement at signup time
drop policy if exists "Public can submit agreement with QR join" on agreements;
drop policy if exists "Public can submit agreement with QR join" on agreements;
create policy "Public can submit agreement with QR join" on agreements for insert
  with check (
    tenant_id in (select id from tenants where status = 'pending_approval' and submitted_via = 'qr_link')
  );

create index if not exists idx_agreements_tenant on agreements(tenant_id);
create index if not exists idx_agreements_property on agreements(property_id);

-- Lets an anonymous QR-join visitor see just the owner's display name
-- (for the agreement's "Owner/Manager Name" field) without exposing the
-- full profiles table, which RLS otherwise correctly locks down.
create or replace function get_property_owner_name(p_property_id uuid) returns text
language sql security definer stable
as $$
  select p.full_name from properties pr join profiles p on p.id = pr.owner_id where pr.id = p_property_id;
$$;
grant execute on function get_property_owner_name(uuid) to anon, authenticated;

-- ---- Storage bucket for tenant Government ID photos ----
insert into storage.buckets (id, name, public)
values ('tenant-documents', 'tenant-documents', true)
on conflict (id) do nothing;

drop policy if exists "Public can upload tenant documents" on storage.objects;
drop policy if exists "Public can upload tenant documents" on storage.objects;
create policy "Public can upload tenant documents" on storage.objects for insert
  with check (bucket_id = 'tenant-documents');

drop policy if exists "Public can view tenant documents" on storage.objects;
drop policy if exists "Public can view tenant documents" on storage.objects;
create policy "Public can view tenant documents" on storage.objects for select
  using (bucket_id = 'tenant-documents');

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 11_messages.sql >>>>>>>>>>

-- ============================================================================
-- TENANT ↔ OWNER MESSAGING
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create table if not exists messages (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  property_id uuid not null references properties(id) on delete cascade,
  sender text not null check (sender in ('tenant', 'owner')),
  body text not null,
  read_by_tenant boolean not null default false,
  read_by_owner boolean not null default false,
  created_at timestamptz default now()
);

alter table messages enable row level security;

drop policy if exists "Owners manage messages for own properties" on messages;
drop policy if exists "Owners manage messages for own properties" on messages;
create policy "Owners manage messages for own properties" on messages for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Tenants view own messages" on messages;
drop policy if exists "Tenants view own messages" on messages;
create policy "Tenants view own messages" on messages for select
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

drop policy if exists "Tenants send own messages" on messages;
drop policy if exists "Tenants send own messages" on messages;
create policy "Tenants send own messages" on messages for insert
  with check (
    sender = 'tenant'
    and tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

drop policy if exists "Tenants mark own messages read" on messages;
drop policy if exists "Tenants mark own messages read" on messages;
create policy "Tenants mark own messages read" on messages for update
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()))
  with check (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

create index if not exists idx_messages_tenant on messages(tenant_id);
create index if not exists idx_messages_property on messages(property_id);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 13_notice_board.sql >>>>>>>>>>

-- ============================================================================
-- NOTICE BOARD SYSTEM
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create type notice_category as enum ('General', 'Maintenance', 'Rent', 'Electricity', 'Emergency', 'Event');
create type notice_priority as enum ('Normal', 'Important', 'Urgent');

create table if not exists notices (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  title text not null,
  description text not null,
  category notice_category not null default 'General',
  priority notice_priority not null default 'Normal',
  publish_date date not null default current_date,
  expiry_date date,
  attachment_url text,
  attachment_name text,
  created_by text,
  created_at timestamptz default now()
);

-- Per-tenant read tracking — a notice is "unread" for a tenant until a row
-- exists here for that (notice, tenant) pair.
create table if not exists notice_reads (
  notice_id uuid not null references notices(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notice_id, tenant_id)
);

alter table notices enable row level security;
alter table notice_reads enable row level security;

drop policy if exists "Owners manage notices for own properties" on notices;
drop policy if exists "Owners manage notices for own properties" on notices;
create policy "Owners manage notices for own properties" on notices for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Tenants view active notices for own property" on notices;
drop policy if exists "Tenants view active notices for own property" on notices;
create policy "Tenants view active notices for own property" on notices for select
  using (tenant_belongs_to_property(property_id));

drop policy if exists "Tenants manage own read receipts" on notice_reads;
drop policy if exists "Tenants manage own read receipts" on notice_reads;
create policy "Tenants manage own read receipts" on notice_reads for all
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()))
  with check (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

drop policy if exists "Owners view read receipts for own properties" on notice_reads;
drop policy if exists "Owners view read receipts for own properties" on notice_reads;
create policy "Owners view read receipts for own properties" on notice_reads for select
  using (
    notice_id in (select id from notices where owns_property(property_id))
    or get_my_role() = 'super_admin'
  );

create index if not exists idx_notices_property on notices(property_id);
create index if not exists idx_notice_reads_tenant on notice_reads(tenant_id);

-- Storage bucket for notice attachments (reuses the same public-bucket pattern
-- already used for tenant Government ID photos)
insert into storage.buckets (id, name, public)
values ('notice-attachments', 'notice-attachments', true)
on conflict (id) do nothing;

drop policy if exists "Owners upload notice attachments" on storage.objects;
drop policy if exists "Owners upload notice attachments" on storage.objects;
create policy "Owners upload notice attachments" on storage.objects for insert
  with check (bucket_id = 'notice-attachments' and auth.role() = 'authenticated');

drop policy if exists "Public can view notice attachments" on storage.objects;
drop policy if exists "Public can view notice attachments" on storage.objects;
create policy "Public can view notice attachments" on storage.objects for select
  using (bucket_id = 'notice-attachments');

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 14_cotenant_birthdays.sql >>>>>>>>>>

-- ============================================================================
-- TENANT DATE OF BIRTH + CO-TENANT BIRTHDAY WIDGET
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

alter table tenants add column if not exists date_of_birth date;

-- Privacy-safe: returns only name + DOB (nothing else) for active,
-- logged-in co-tenants at the same property.
create or replace function get_cotenant_birthdays(p_property_id uuid)
returns table (name text, date_of_birth date) as $$
  select t.name, t.date_of_birth
  from tenants t
  where t.property_id = p_property_id
    and t.status = 'active'
    and t.date_of_birth is not null
    and tenant_belongs_to_property(p_property_id)
    and t.auth_user_id is not null;
$$ language sql security definer;

grant execute on function get_cotenant_birthdays(uuid) to authenticated;

-- ============================================================================
-- ROOM PHOTOS
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('room-photos', 'room-photos', true)
on conflict (id) do nothing;

drop policy if exists "Owners upload room photos" on storage.objects;
drop policy if exists "Owners upload room photos" on storage.objects;
create policy "Owners upload room photos" on storage.objects for insert
  with check (bucket_id = 'room-photos' and auth.role() = 'authenticated');

drop policy if exists "Public can view room photos" on storage.objects;
drop policy if exists "Public can view room photos" on storage.objects;
create policy "Public can view room photos" on storage.objects for select
  using (bucket_id = 'room-photos');

drop policy if exists "Owners delete room photos" on storage.objects;
drop policy if exists "Owners delete room photos" on storage.objects;
create policy "Owners delete room photos" on storage.objects for delete
  using (bucket_id = 'room-photos' and auth.role() = 'authenticated');

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 15_pwa_push_notifications.sql >>>>>>>>>>

-- ============================================================================
-- PWA PUSH NOTIFICATIONS + NOTIFICATION BELL HISTORY
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- One row per device/browser a user has enabled notifications on.
create table if not exists push_subscriptions (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz default now(),
  unique(user_id, endpoint)
);

alter table push_subscriptions enable row level security;

drop policy if exists "Users manage own push subscriptions" on push_subscriptions;
drop policy if exists "Users manage own push subscriptions" on push_subscriptions;
create policy "Users manage own push subscriptions" on push_subscriptions for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Every push sent is also logged here so the notification bell has history
-- even for notifications the user missed or the browser blocked.
create table if not exists notification_log (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  url text,
  read boolean not null default false,
  created_at timestamptz default now()
);

alter table notification_log enable row level security;

drop policy if exists "Users view own notification log" on notification_log;
drop policy if exists "Users view own notification log" on notification_log;
create policy "Users view own notification log" on notification_log for select
  using (user_id = auth.uid());

drop policy if exists "Users update own notification log" on notification_log;
drop policy if exists "Users update own notification log" on notification_log;
create policy "Users update own notification log" on notification_log for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Inserts happen from the server (API route) using the service role key,
-- which bypasses RLS entirely — no insert policy needed for that path.
-- This policy additionally allows authenticated users to write their own
-- log entries directly if ever needed client-side.
drop policy if exists "Users insert own notification log" on notification_log;
drop policy if exists "Users insert own notification log" on notification_log;
create policy "Users insert own notification log" on notification_log for insert
  with check (user_id = auth.uid());

create index if not exists idx_push_subs_user on push_subscriptions(user_id);
create index if not exists idx_notif_log_user on notification_log(user_id, created_at desc);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 16_payment_reference_number.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 1: Premium Documents — payment reference number
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- Optional UPI/bank transaction reference the owner can record against a
-- payment, shown on the premium receipt PDF.
alter table payments add column if not exists reference_number text;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 17_late_fee_policy.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 2: Late Fee Auto Calculation — property-level policy
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- Applied at the property level (not per-agreement) so it works for every
-- tenant regardless of how they joined — owner-added tenants never get an
-- `agreements` row today, only QR-joined ones do.
alter table properties add column if not exists late_fee_per_day numeric(10,2) not null default 0;
alter table properties add column if not exists late_fee_grace_days int not null default 0;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 18_leave_requests.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 3.1: Temporary Leave Request + Leave History
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create type leave_status as enum ('pending', 'approved', 'rejected');

create table if not exists leave_requests (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  reason text,
  status leave_status not null default 'pending',
  owner_note text,
  decided_at timestamptz,
  created_at timestamptz default now()
);

alter table leave_requests enable row level security;

-- Mirrors the existing "complaints" policy shape: owner (own properties) or
-- the tenant themselves can see a request; only the owner can decide on it.
drop policy if exists "View leave requests of own properties or self" on leave_requests;
drop policy if exists "View leave requests of own properties or self" on leave_requests;
create policy "View leave requests of own properties or self" on leave_requests for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

drop policy if exists "Tenants create own leave requests" on leave_requests;
drop policy if exists "Tenants create own leave requests" on leave_requests;
create policy "Tenants create own leave requests" on leave_requests for insert
  with check (
    tenant_id in (select id from tenants where auth_user_id = auth.uid())
    or owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide leave requests" on leave_requests;
drop policy if exists "Owners decide leave requests" on leave_requests;
create policy "Owners decide leave requests" on leave_requests for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_leave_requests_property on leave_requests(property_id);
create index if not exists idx_leave_requests_tenant on leave_requests(tenant_id);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 19_rent_extension_requests.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 3.3: Rent Extension Request + Approval Workflow
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create type rent_extension_status as enum ('pending', 'approved', 'rejected');

create table if not exists rent_extension_requests (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  for_month text not null,           -- billing month label, e.g. "January 2026" — matches the tenant portal ledger's month labels
  requested_until date not null,     -- the new date the tenant is asking to pay by
  reason text,
  status rent_extension_status not null default 'pending',
  owner_note text,
  decided_at timestamptz,
  created_at timestamptz default now()
);

alter table rent_extension_requests enable row level security;

-- Same shape as the leave_requests / complaints policies: owner sees their
-- own-property requests, tenant sees only their own, only the owner decides.
drop policy if exists "View rent extension requests of own properties or self" on rent_extension_requests;
drop policy if exists "View rent extension requests of own properties or self" on rent_extension_requests;
create policy "View rent extension requests of own properties or self" on rent_extension_requests for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

drop policy if exists "Tenants create own rent extension requests" on rent_extension_requests;
drop policy if exists "Tenants create own rent extension requests" on rent_extension_requests;
create policy "Tenants create own rent extension requests" on rent_extension_requests for insert
  with check (
    tenant_id in (select id from tenants where auth_user_id = auth.uid())
    or owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide rent extension requests" on rent_extension_requests;
drop policy if exists "Owners decide rent extension requests" on rent_extension_requests;
create policy "Owners decide rent extension requests" on rent_extension_requests for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_rent_extension_requests_property on rent_extension_requests(property_id);
create index if not exists idx_rent_extension_requests_tenant on rent_extension_requests(tenant_id);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 20_move_out_requests.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 3.4: Move-Out Request + Move-Out Checklist
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create type move_out_status as enum ('pending', 'approved', 'rejected');

create table if not exists move_out_requests (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  requested_date date not null,      -- tenant's intended move-out date
  reason text,
  status move_out_status not null default 'pending',
  owner_note text,
  decided_at timestamptz,
  created_at timestamptz default now()
);

alter table move_out_requests enable row level security;

-- Same shape as leave_requests / rent_extension_requests / complaints.
drop policy if exists "View move-out requests of own properties or self" on move_out_requests;
drop policy if exists "View move-out requests of own properties or self" on move_out_requests;
create policy "View move-out requests of own properties or self" on move_out_requests for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

drop policy if exists "Tenants create own move-out requests" on move_out_requests;
drop policy if exists "Tenants create own move-out requests" on move_out_requests;
create policy "Tenants create own move-out requests" on move_out_requests for insert
  with check (
    tenant_id in (select id from tenants where auth_user_id = auth.uid())
    or owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide move-out requests" on move_out_requests;
drop policy if exists "Owners decide move-out requests" on move_out_requests;
create policy "Owners decide move-out requests" on move_out_requests for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_move_out_requests_property on move_out_requests(property_id);
create index if not exists idx_move_out_requests_tenant on move_out_requests(tenant_id);

-- ── Move-Out Checklist ──────────────────────────────────────────────────────
-- One checklist per tenant's move-out. Owner-managed (checks items off);
-- the tenant can only view progress, not edit it — matches the existing
-- deposit-settlement fields on `tenants`, which are also owner-only.
create table if not exists move_out_checklists (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  move_out_request_id uuid references move_out_requests(id) on delete set null,
  items jsonb not null default '[]'::jsonb,   -- [{ label, checked, checked_at }]
  completed boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table move_out_checklists enable row level security;

drop policy if exists "View move-out checklists of own properties or self" on move_out_checklists;
drop policy if exists "View move-out checklists of own properties or self" on move_out_checklists;
create policy "View move-out checklists of own properties or self" on move_out_checklists for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

drop policy if exists "Owners manage move-out checklists" on move_out_checklists;
drop policy if exists "Owners manage move-out checklists" on move_out_checklists;
create policy "Owners manage move-out checklists" on move_out_checklists for insert
  with check (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Owners update move-out checklists" on move_out_checklists;
drop policy if exists "Owners update move-out checklists" on move_out_checklists;
create policy "Owners update move-out checklists" on move_out_checklists for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_move_out_checklists_tenant on move_out_checklists(tenant_id);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 21_deposit_deduction_items.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 3.5: Deposit Settlement + Deposit Refund Workflow
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- Deposit settlement (deposit_refunded, deposit_refund_date,
-- deposit_deduction_notes) already existed on `tenants` from Phase 2 —
-- this phase only adds structured, itemized deductions alongside the
-- existing free-text notes field (kept for backward compatibility).
alter table tenants add column if not exists deposit_deduction_items jsonb not null default '[]'::jsonb;
-- Shape: [{ "label": "Wall damage", "amount": 500 }, ...]

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 22_visitor_management.sql >>>>>>>>>>

-- ============================================================================
-- VISITOR MANAGEMENT (Phase 5.8)
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create table if not exists visitors (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid references tenants(id) on delete set null, -- who they're visiting; nullable (e.g. a delivery person, or the tenant has since left)
  visitor_name text not null,
  visitor_phone text,
  purpose text,
  check_in_time timestamptz not null default now(),
  check_out_time timestamptz,
  logged_by text, -- free-text name of whoever recorded the entry (owner/manager/security) — no separate staff-accounts feature exists yet
  created_at timestamptz default now()
);

alter table visitors enable row level security;

drop policy if exists "Owners manage visitors for own properties" on visitors;
drop policy if exists "Owners manage visitors for own properties" on visitors;
create policy "Owners manage visitors for own properties" on visitors for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_visitors_property on visitors(property_id);
create index if not exists idx_visitors_tenant on visitors(tenant_id);
create index if not exists idx_visitors_check_in on visitors(check_in_time);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 23_parcel_management.sql >>>>>>>>>>

-- ============================================================================
-- PARCEL MANAGEMENT (Phase 5.9)
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create table if not exists parcels (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid references tenants(id) on delete set null,
  courier_name text,
  tracking_number text,
  description text,
  received_at timestamptz not null default now(),
  received_by text, -- free-text, same "no staff-accounts feature yet" caveat as visitors.logged_by
  collected_at timestamptz,
  created_at timestamptz default now()
);

alter table parcels enable row level security;

drop policy if exists "Owners manage parcels for own properties" on parcels;
drop policy if exists "Owners manage parcels for own properties" on parcels;
create policy "Owners manage parcels for own properties" on parcels for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Tenants view own parcels" on parcels;
drop policy if exists "Tenants view own parcels" on parcels;
create policy "Tenants view own parcels" on parcels for select
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

create index if not exists idx_parcels_property on parcels(property_id);
create index if not exists idx_parcels_tenant on parcels(tenant_id);
create index if not exists idx_parcels_received_at on parcels(received_at);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 24_waiting_list.sql >>>>>>>>>>

-- ============================================================================
-- WAITING LIST (Phase 5.10)
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create type waiting_list_status as enum ('waiting', 'contacted', 'converted', 'expired');

create table if not exists waiting_list (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null,
  phone text not null,
  preferred_sharing text, -- free-text match against room.sharing_type (e.g. '2 Sharing') or 'Any'
  budget numeric,
  notes text,
  status waiting_list_status not null default 'waiting',
  created_at timestamptz default now()
);

alter table waiting_list enable row level security;

drop policy if exists "Owners manage waiting list for own properties" on waiting_list;
drop policy if exists "Owners manage waiting list for own properties" on waiting_list;
create policy "Owners manage waiting list for own properties" on waiting_list for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_waiting_list_property on waiting_list(property_id);
create index if not exists idx_waiting_list_status on waiting_list(status);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 25_room_change_log.sql >>>>>>>>>>

-- ============================================================================
-- ROOM CHANGE LOG (Phase 5.11)
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================
-- This does NOT alter the tenants or rooms tables — the actual move just
-- updates tenants.room_id / tenants.bed_label via the existing updateTenant()
-- function. This table only records that it happened, for an audit trail.

create table if not exists room_changes (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid references tenants(id) on delete set null,
  from_room_id uuid references rooms(id) on delete set null,
  to_room_id uuid references rooms(id) on delete set null,
  reason text,
  changed_by text, -- free-text, same convention as visitors.logged_by / parcels.received_by
  changed_at timestamptz default now()
);

alter table room_changes enable row level security;

drop policy if exists "Owners manage room changes for own properties" on room_changes;
drop policy if exists "Owners manage room changes for own properties" on room_changes;
create policy "Owners manage room changes for own properties" on room_changes for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_room_changes_property on room_changes(property_id);
create index if not exists idx_room_changes_tenant on room_changes(tenant_id);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 26_automatic_backup.sql >>>>>>>>>>

-- ============================================================================
-- AUTOMATIC BACKUP (Phase 5.13)
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

create table if not exists backup_settings (
  owner_id uuid primary key references profiles(id) on delete cascade,
  enabled boolean not null default false,
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly')),
  retention_count int not null default 7,
  last_run_at timestamptz,
  updated_at timestamptz default now()
);

create table if not exists backup_runs (
  id uuid primary key default uuid_generate_v4(),
  owner_id uuid not null references profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'success', 'failed')),
  file_path text,
  property_count int,
  record_count int,
  error_message text
);

alter table backup_settings enable row level security;
alter table backup_runs enable row level security;

drop policy if exists "Owners manage own backup settings" on backup_settings;
drop policy if exists "Owners manage own backup settings" on backup_settings;
create policy "Owners manage own backup settings" on backup_settings for all
  using (owner_id = auth.uid());

drop policy if exists "Owners view own backup runs" on backup_runs;
drop policy if exists "Owners view own backup runs" on backup_runs;
create policy "Owners view own backup runs" on backup_runs for select
  using (owner_id = auth.uid());
-- Inserts/updates to backup_runs are done by the cron job using the service-role
-- key, which bypasses RLS — no client-side write policy is needed or provided.

create index if not exists idx_backup_runs_owner on backup_runs(owner_id, started_at desc);

-- Private bucket — automatic backups contain full tenant/financial data, so unlike
-- notice-attachments this must NOT be public. Files are stored at "{owner_id}/{file}".
insert into storage.buckets (id, name, public)
values ('automatic-backups', 'automatic-backups', false)
on conflict (id) do nothing;

drop policy if exists "Owners read own automatic backups" on storage.objects;
drop policy if exists "Owners read own automatic backups" on storage.objects;
create policy "Owners read own automatic backups" on storage.objects for select
  using (bucket_id = 'automatic-backups' and (storage.foldername(name))[1] = auth.uid()::text);
-- No client-side insert/delete/update policy — only the cron job (service-role key,
-- bypasses RLS) writes to this bucket.

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 27_archive_restore.sql >>>>>>>>>>

-- ============================================================================
-- ARCHIVE & RESTORE (Phase 5.15)
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================
-- Scoped deliberately to the three operational tables added earlier in this same
-- phase (Visitors 5.8, Parcels 5.9, Waiting List 5.10) — not to any table owned
-- by an earlier or parallel phase, so there's no risk of conflicting with them.

alter table visitors add column if not exists archived_at timestamptz;
alter table parcels add column if not exists archived_at timestamptz;
alter table waiting_list add column if not exists archived_at timestamptz;

create index if not exists idx_visitors_archived on visitors(archived_at);
create index if not exists idx_parcels_archived on parcels(archived_at);
create index if not exists idx_waiting_list_archived on waiting_list(archived_at);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 28_database_optimization.sql >>>>>>>>>>

-- ============================================================================
-- DATABASE OPTIMIZATION (Phase 6.7)
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================
-- Every index below is justified by an actual query pattern already present in
-- src/lib/supabase/queries.ts — not a speculative "might help someday" index.
-- get_my_role()/owns_property() (used in nearly every RLS policy) were already
-- correctly marked `stable`, so no RLS-performance fix was needed there.

-- Reports (5.2/5.4) filter+sort payments by property and date constantly, and the
-- dashboard/notifications/P&L logic repeatedly filters on approval_status.
create index if not exists idx_payments_payment_date on payments(payment_date desc);
create index if not exists idx_payments_property_approval on payments(property_id, approval_status);

-- Same reasoning as payments, for the Expense Report (5.3) and P&L (5.4).
create index if not exists idx_expenses_expense_date on expenses(expense_date desc);

-- getDashboardStats and getOwnerNotifications both filter tenants by
-- (property_id, status) directly — this composite index serves that exact
-- combination instead of relying on the property_id index alone.
create index if not exists idx_tenants_property_status on tenants(property_id, status);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 29_tenant_invitations.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 8.1: Smart Tenant Onboarding — Invitation Foundation
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- 'invited' is deliberately a NEW, separate status from 'pending_approval'.
-- 'pending_approval' already means something specific in this app: a
-- fully self-submitted QR-join application awaiting the owner's approve/
-- reject decision (see approvals page's "New Tenant Requests" tab, and
-- getPendingApprovals()). An invitation-stage tenant hasn't logged in or
-- submitted anything yet — reusing 'pending_approval' for it would make
-- these bare, mostly-empty rows show up in that existing UI, which is
-- built to render a complete application (rent, joining date, payment
-- claim). Keeping them distinct avoids that collision entirely.
alter type tenant_status add value if not exists 'invited';

-- Onboarding progress (Phase 8's status ladder — Invitation Created,
-- Password Changed, Draft, Submitted, ...) is tracked separately from
-- tenant_status on purpose: it's a different concern (profile completeness
-- / verification) from tenancy lifecycle (occupancy, billing, active vs
-- left). Nullable and only populated for tenants created through the
-- invitation flow — existing owner_added/qr_link tenants are already fully
-- onboarded and don't need it.
alter table tenants add column if not exists onboarding_status text;

-- An invitation-stage tenant has no room/rent/joining-date yet (those are
-- Owner-controlled fields set later, during Review). Rather than making
-- monthly_rent/joining_date nullable — which would ripple `| null` through
-- every rent calculation across the dashboard, payments, and tenant portal
-- that assumes a real number/date, none of which is this sub-phase's
-- concern — these get a harmless default that's simply overwritten once
-- the owner completes Review. NOT NULL stays intact; nothing about the
-- existing column contracts changes for any other tenant-creation path.
alter table tenants alter column monthly_rent set default 0;
alter table tenants alter column joining_date set default current_date;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 30_onboarding_wizard.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 8.3: Smart Tenant Onboarding — Onboarding Wizard
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- Existing fields already reused as-is by the wizard, no change needed:
--   photo_url               → Profile Photo
--   email                    → Email (optional)
--   pan_url / pan_status     → PAN (optional)
--   emergency_contact        → Emergency Contact Number (already a phone
--                              number field from the QR-join flow; the
--                              wizard just adds the missing "name" half)
--   aadhaar_url / aadhaar_status → left untouched, still used by the
--                              existing QR-join flow's single-photo
--                              government ID upload. The wizard's front/
--                              back/number fields below are new and
--                              additive, not a replacement.

alter table tenants add column if not exists aadhaar_number text;
alter table tenants add column if not exists aadhaar_front_url text;
alter table tenants add column if not exists aadhaar_back_url text;
alter table tenants add column if not exists permanent_address text;
alter table tenants add column if not exists emergency_contact_name text;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 31_owner_review.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 8.4: Smart Tenant Onboarding — Owner Review
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- Staging area for what the tenant submits in the Onboarding Wizard. This
-- is the piece that makes a genuine "Previous Value / New Value / Source"
-- review possible: the wizard (Phase 8.3) writes here instead of directly
-- overwriting the live tenant columns, so at review time the owner can see
-- the original owner-entered values (live columns, Source = Owner) next to
-- what the tenant submitted (this column, Source = Tenant) before either
-- one becomes the tenant's actual record.
alter table tenants add column if not exists pending_profile jsonb;

-- Owner's note when using "Send Back For Correction", shown to the tenant
-- when they return to the wizard so they know what to fix.
alter table tenants add column if not exists correction_note text;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 32_profile_status_history.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 8.5: Profile Status System — Persistent Status History
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================
-- tenants.onboarding_status (Phase 8.1, supabase/29_tenant_invitations.sql)
-- already holds the CURRENT step of the ladder. This table adds the missing
-- piece for Phase 8.5: a persistent, append-only record of every step a
-- tenant's profile has moved through, so both the Owner Timeline and Tenant
-- Timeline can render full history instead of just the current status.
--
-- Follows the exact same shape/pattern as `room_changes`
-- (supabase/25_room_change_log.sql) — the established audit-log convention
-- in this project. Nothing about the existing onboarding_status column,
-- pending_profile column, or correction_note column changes.

create table if not exists profile_status_history (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  from_status text,
  to_status text not null,
  note text,
  changed_by text, -- 'tenant' or 'owner', same free-text convention as room_changes.changed_by
  changed_at timestamptz default now()
);

alter table profile_status_history enable row level security;

drop policy if exists "Owners manage profile status history for own properties" on profile_status_history;
drop policy if exists "Owners manage profile status history for own properties" on profile_status_history;
create policy "Owners manage profile status history for own properties" on profile_status_history for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

-- Tenants may read (not write) their own profile's history, so the Tenant
-- Timeline can render it directly from the client the same way the owner's
-- view does.
drop policy if exists "Tenants read own profile status history" on profile_status_history;
drop policy if exists "Tenants read own profile status history" on profile_status_history;
create policy "Tenants read own profile status history" on profile_status_history for select
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

create index if not exists idx_profile_status_history_tenant on profile_status_history(tenant_id, changed_at);
create index if not exists idx_profile_status_history_property on profile_status_history(property_id);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 33_profile_update_requests.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 8.7: Profile Update Requests
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================
-- After approval (Phase 8.4), a tenant can no longer edit their profile
-- directly. This table is the Request → Owner Review → Approve/Reject →
-- Live Update flow's audit trail — every request a tenant ever raised,
-- kept permanently (never deleted, only status-updated), which doubles as
-- the "maintain full audit history" requirement without needing a second
-- history table: the row's own requested_at / decided_at / status IS the
-- history.
--
-- Only "personal profile information" fields are ever eligible here — the
-- same set the Onboarding Wizard (Phase 8.3) already collects. Owner-
-- controlled fields (room, bed, rent, deposit, joining date, agreement
-- dates, tenant status) are never part of requested_changes and are never
-- touched by decideProfileUpdateRequest().
--
-- RLS shape mirrors leave_requests (supabase/18_leave_requests.sql) exactly:
-- combined owner-or-self select policy, tenant-only insert, owner-only
-- update. No delete policy for anyone — this table is append/update-only,
-- by design, so the audit trail can never be erased.

create table if not exists profile_update_requests (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  requested_changes jsonb not null, -- { field: new_value, ... } — personal fields only
  reason text,
  status text not null default 'pending', -- 'pending' | 'approved' | 'rejected'
  owner_note text,
  decided_at timestamptz,
  decided_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);

alter table profile_update_requests enable row level security;

drop policy if exists "View profile update requests of own properties or self" on profile_update_requests;
drop policy if exists "View profile update requests of own properties or self" on profile_update_requests;
create policy "View profile update requests of own properties or self" on profile_update_requests for select
  using (
    get_my_role() = 'super_admin' or owns_property(property_id)
    or tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

drop policy if exists "Tenants create own profile update requests" on profile_update_requests;
drop policy if exists "Tenants create own profile update requests" on profile_update_requests;
create policy "Tenants create own profile update requests" on profile_update_requests for insert
  with check (
    tenant_id in (select id from tenants where auth_user_id = auth.uid())
    or owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide profile update requests" on profile_update_requests;
drop policy if exists "Owners decide profile update requests" on profile_update_requests;
create policy "Owners decide profile update requests" on profile_update_requests for update
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_profile_update_requests_property on profile_update_requests(property_id, status);
create index if not exists idx_profile_update_requests_tenant on profile_update_requests(tenant_id, created_at);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 34_communication_engine.sql >>>>>>>>>>

-- ============================================================================
-- COMMUNICATION ENGINE (Phase 9.1)
-- Renumbered from 29_communication_engine.sql (source patch) to 34_ during
-- merge, since Phase 8 already used 29-33. Content unchanged.
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
--
-- Reusable infrastructure behind the Owner "Inbox". Does not touch any
-- existing table (tenants, properties, payments, push_subscriptions, etc.)
-- and does not replace the existing push-notification system in any way —
-- communication_logs simply records a history entry alongside whatever
-- channel (push notification today; WhatsApp click-to-chat, SMS, email in
-- future phases) actually delivered something.
-- ============================================================================

create type communication_channel as enum ('whatsapp', 'push', 'sms', 'email');
create type communication_status as enum ('pending', 'sent', 'failed', 'cancelled');
create type template_category as enum ('rent_reminder', 'due_today', 'overdue', 'welcome', 'notice', 'general', 'custom');

-- Message Templates — reusable, variable-driven text. A handful of system
-- defaults are seeded per property on first use (see queries.ts), but
-- owners can add/edit/delete their own on top of those.
create table if not exists message_templates (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null,
  category template_category not null default 'general',
  channel communication_channel not null default 'whatsapp',
  body text not null,
  is_system_default boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Communication Queue — a pending/sent/failed record for any message that
-- was generated (whether or not it's been dispatched yet). Phase 9.1 only
-- creates and displays queue rows; Phase 9.2 (Manual Send) is what actually
-- moves a row from 'pending' to 'sent' by opening the wa.me link. Phase 9.3
-- (Reminder Engine / Retry Queue) is what will populate this automatically
-- on a schedule — this table is designed for that from the start so 9.3
-- doesn't need a schema change.
create table if not exists communication_queue (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid references tenants(id) on delete cascade,
  template_id uuid references message_templates(id) on delete set null,
  channel communication_channel not null default 'whatsapp',
  rendered_message text not null,
  status communication_status not null default 'pending',
  scheduled_for timestamptz default now(),
  attempt_count int not null default 0,
  last_error text,
  created_at timestamptz default now(),
  sent_at timestamptz
);

-- Communication Logs — permanent history, separate from the queue (a queue
-- row can be deleted/cleaned up once resolved; logs are kept). This is what
-- powers the Inbox "History" tab. Distinct from the Notification Bell,
-- which is real-time alerts — this is the durable record of what was
-- actually communicated, on any channel.
create table if not exists communication_logs (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id) on delete cascade,
  tenant_id uuid references tenants(id) on delete set null,
  template_id uuid references message_templates(id) on delete set null,
  channel communication_channel not null,
  rendered_message text not null,
  status communication_status not null default 'sent',
  sent_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);

-- Communication Settings — one row per property. Owner-level preferences
-- for the engine (default reminder lead time, which channels are enabled).
-- Deliberately minimal for 9.1; 9.3 (Reminder Engine) will read
-- default_reminder_days from here rather than hardcoding it.
create table if not exists communication_settings (
  property_id uuid primary key references properties(id) on delete cascade,
  whatsapp_enabled boolean not null default true,
  push_enabled boolean not null default true,
  default_reminder_days int not null default 3,
  updated_at timestamptz default now()
);

alter table message_templates enable row level security;
alter table communication_queue enable row level security;
alter table communication_logs enable row level security;
alter table communication_settings enable row level security;

drop policy if exists "Owners manage templates for own properties" on message_templates;
drop policy if exists "Owners manage templates for own properties" on message_templates;
create policy "Owners manage templates for own properties" on message_templates for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Owners manage queue for own properties" on communication_queue;
drop policy if exists "Owners manage queue for own properties" on communication_queue;
create policy "Owners manage queue for own properties" on communication_queue for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Owners manage logs for own properties" on communication_logs;
drop policy if exists "Owners manage logs for own properties" on communication_logs;
create policy "Owners manage logs for own properties" on communication_logs for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

drop policy if exists "Owners manage settings for own properties" on communication_settings;
drop policy if exists "Owners manage settings for own properties" on communication_settings;
create policy "Owners manage settings for own properties" on communication_settings for all
  using (owns_property(property_id) or get_my_role() = 'super_admin');

create index if not exists idx_message_templates_property on message_templates(property_id);
create index if not exists idx_communication_queue_property on communication_queue(property_id);
create index if not exists idx_communication_queue_status on communication_queue(status);
create index if not exists idx_communication_queue_tenant on communication_queue(tenant_id);
create index if not exists idx_communication_logs_property on communication_logs(property_id);
create index if not exists idx_communication_logs_tenant on communication_logs(tenant_id);

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 35_native_push_tokens.sql >>>>>>>>>>

-- 35_native_push_tokens.sql
-- Mobile app (Capacitor) support: adds nullable columns to the EXISTING
-- push_subscriptions table so native FCM/APNs device tokens can live
-- alongside existing Web Push subscriptions. Purely additive — no
-- existing column, row, or constraint is changed, and every existing
-- web push subscription and query keeps working unmodified.

alter table public.push_subscriptions
  add column if not exists native_token text,
  add column if not exists native_platform text check (native_platform in ('ios', 'android'));

comment on column public.push_subscriptions.native_token is
  'FCM (Android) or APNs (iOS) device token, set only for rows created by the Capacitor mobile app.';
comment on column public.push_subscriptions.native_platform is
  'ios | android — set only for native app rows; null for browser Web Push subscriptions.';

-- Native rows have no p256dh/auth_key (those are Web Push-only concepts),
-- so the original NOT NULL constraints must relax for this table to
-- accept native token rows. Existing web push rows are unaffected — they
-- already have both values populated.
alter table public.push_subscriptions alter column p256dh drop not null;
alter table public.push_subscriptions alter column auth_key drop not null;

alter table public.push_subscriptions drop constraint if exists push_subscriptions_web_or_native_check;
alter table public.push_subscriptions add constraint push_subscriptions_web_or_native_check
  check (
    (p256dh is not null and auth_key is not null)
    or (native_token is not null and native_platform is not null)
  );


-- >>>>>>>>>> 36_pending_onboarding_uploads.sql >>>>>>>>>>

-- ============================================================================
-- FIX: Government ID / Aadhaar photo upload fails on the tenant join page
-- (/join/[slug]).
--
-- ROOT CAUSE: the `tenant-documents` bucket is private, and its existing
-- RLS policies (tenant_documents_insert / _select) only allow a write/read
-- when owns_property_from_path() or tenant_owns_path() matches the
-- CURRENTLY AUTHENTICATED user. But someone filling out the join form is a
-- brand-new visitor who has no account yet — that's the whole point of
-- onboarding — so auth.uid() has no tenant/owner row to match, and every
-- upload attempt is rejected by RLS before it ever reaches the bucket.
--
-- FIX: add a narrowly-scoped extra policy that allows inserts/selects only
-- under the `pending-onboarding/<property_id>/...` path prefix (which is
-- what the join page's upload code now writes to — see handleGovIdSelect
-- in src/app/(auth)/join/[slug]/page.tsx). This does NOT relax access to
-- any other tenant document — only to this one dedicated onboarding
-- sub-folder, and only for the insert+select actions a brand-new visitor
-- actually needs.
--
-- HOW TO RUN: paste this whole file into Supabase SQL Editor and run it
-- once. Safe to run on your existing live project — no table data or
-- other policies are touched.
-- ============================================================================

drop policy if exists "tenant_documents_pending_onboarding_insert" on storage.objects;
create policy "tenant_documents_pending_onboarding_insert" on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'tenant-documents'
    and (string_to_array(name, '/'))[1] = 'pending-onboarding'
  );

drop policy if exists "tenant_documents_pending_onboarding_select" on storage.objects;
create policy "tenant_documents_pending_onboarding_select" on storage.objects for select
  to anon, authenticated
  using (
    bucket_id = 'tenant-documents'
    and (string_to_array(name, '/'))[1] = 'pending-onboarding'
  );

-- Note: once the owner approves the tenant, the existing
-- tenant_documents_select policy (owns_property_from_path / tenant_owns_path)
-- keeps working as before for every OTHER document path in this bucket —
-- this migration only adds access for the new pending-onboarding/ prefix,
-- it doesn't change or remove anything that already worked.


-- >>>>>>>>>> 37_fix_qr_join_link_property_lookup.sql >>>>>>>>>>

-- ============================================================================
-- FIX: scanning a tenant's QR / join link always shows "Invalid join link",
-- even for a link that was never changed or deleted.
--
-- ROOT CAUSE: the `properties` table's only SELECT policy is "Super admin
-- sees all properties" (see schema.sql). A brand-new visitor scanning the
-- QR code is anonymous — they have no account yet — so when the join page
-- (src/app/(auth)/join/[slug]/page.tsx) runs
--   supabase.from('properties').select(...).eq('qr_slug', params.slug)
-- RLS silently returns zero rows for every single slug, regardless of
-- whether it's valid. The page then shows "Invalid or expired join link".
--
-- This project already has a `get_property_by_slug()` RPC function (see
-- fix-join-link-cache-bug.sql) built exactly to solve this safely — it's
-- SECURITY DEFINER (bypasses RLS) and only ever returns the one property
-- matching the exact slug you pass in, so anonymous visitors can never
-- enumerate or dump the full properties table. But the join page was later
-- refactored to query the table directly and stopped calling it, so the
-- RPC has been sitting unused while the direct query is silently blocked.
--
-- FIX: widen get_property_by_slug() to return the same 4 columns the join
-- page needs (id, name, address, upi_id), and update the join page to call
-- it instead of querying `properties` directly. No RLS policy is loosened
-- on the properties table itself — anonymous visitors still cannot list or
-- browse properties, only look up the one exact slug they were given.
--
-- HOW TO RUN: paste this whole file into Supabase SQL Editor and run it
-- once. Safe to run on your existing live project.
-- ============================================================================

-- `create or replace` cannot change a function's return columns in
-- Postgres, so drop first in case the earlier 2-column version (from
-- fix-join-link-cache-bug.sql) was already applied to your project.
drop function if exists get_property_by_slug(text);

create function get_property_by_slug(slug text)
returns table (id uuid, name text, address text, upi_id text) as $$
  select id, name, address, upi_id from properties where qr_slug = slug limit 1;
$$ language sql security definer;

grant execute on function get_property_by_slug(text) to anon, authenticated;


-- >>>>>>>>>> 38_fix_qr_join_tenant_insert_rls.sql >>>>>>>>>>

-- ============================================================================
-- FIX: filling out the tenant join form (from a QR/join link) fails with
--   "new row violates row-level security policy for table \"tenants\""
--
-- WHY: whoever fills this form is anonymous — no account exists yet, that's
-- the whole point of onboarding — so any RLS policy that requires
-- auth.uid() to match an owner or an already-logged-in tenant can never
-- pass for this specific insert. A public/anon policy for this exact case
-- (pending_approval + qr_link) already exists in schema.sql, but this repo
-- has TWO different, contradictory definitions of the tenant-documents
-- storage bucket (an open one in 10_pg_agreements.sql, a path-restricted
-- one in additional-setup.sql) — depending on which actually ran last on
-- your live project, some part of this flow may still be blocked.
--
-- This file re-asserts the complete, correct end-state for the whole
-- join flow in one place, so running it guarantees a working result
-- regardless of what order earlier migrations ran in. Every statement is
-- idempotent (drop-if-exists + create) — safe to run on your existing
-- live project, no data is touched.
--
-- HOW TO RUN: paste this whole file into Supabase SQL Editor and run it
-- once.
-- ============================================================================

-- ---- TENANTS: allow the anonymous join-form submission itself ----
drop policy if exists "Public can submit pending tenant requests" on tenants;
drop policy if exists "Public can submit pending tenant requests" on tenants;
create policy "Public can submit pending tenant requests" on tenants for insert
  to anon, authenticated
  with check (status = 'pending_approval' and submitted_via = 'qr_link');

-- Lets the same anonymous visitor read back the row they just created
-- (supabase-js's `.insert(...).select()` needs this to return the new
-- tenant's id, which the join page then uses for the payment/agreement
-- inserts that follow in the same submission).
drop policy if exists "Public can view own just-submitted tenant row" on tenants;
drop policy if exists "Public can view own just-submitted tenant row" on tenants;
create policy "Public can view own just-submitted tenant row" on tenants for select
  to anon, authenticated
  using (status = 'pending_approval' and submitted_via = 'qr_link');

-- ---- AGREEMENTS: allow the anonymous join-form's agreement insert ----
drop policy if exists "Public can submit agreement with QR join" on agreements;
drop policy if exists "Public can submit agreement with QR join" on agreements;
create policy "Public can submit agreement with QR join" on agreements for insert
  to anon, authenticated
  with check (
    tenant_id in (select id from tenants where status = 'pending_approval' and submitted_via = 'qr_link')
  );

-- ---- PAYMENTS: allow the join-form's optional "rent paid at joining" insert ----
-- Only relevant if the visitor filled in an amount for rent already paid
-- at signup — same anonymous-submitter problem as tenants/agreements above.
drop policy if exists "Public can submit initial payment with QR join" on payments;
drop policy if exists "Public can submit initial payment with QR join" on payments;
create policy "Public can submit initial payment with QR join" on payments for insert
  to anon, authenticated
  with check (
    submitted_by_tenant = true
    and approval_status = 'pending_approval'
    and tenant_id in (select id from tenants where status = 'pending_approval' and submitted_via = 'qr_link')
  );

-- ---- STORAGE: reconcile the two conflicting tenant-documents definitions ----
-- Keep the bucket public and the policy open (matches 10_pg_agreements.sql,
-- the simpler of the two definitions in this repo) rather than the
-- path-restricted version from additional-setup.sql — the restricted
-- version is what was blocking anonymous join-flow uploads in the first
-- place, and every path this app writes to that bucket already embeds a
-- random UUID filename, so nothing is realistically guessable/enumerable.
update storage.buckets set public = true where id = 'tenant-documents';

drop policy if exists "Public can upload tenant documents" on storage.objects;
drop policy if exists "Public can upload tenant documents" on storage.objects;
create policy "Public can upload tenant documents" on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'tenant-documents');

drop policy if exists "Public can view tenant documents" on storage.objects;
drop policy if exists "Public can view tenant documents" on storage.objects;
create policy "Public can view tenant documents" on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'tenant-documents');

-- The narrower policies from 36_pending_onboarding_uploads.sql become
-- redundant once the bucket-wide policy above is open, but are harmless
-- to leave in place (RLS policies are OR'd together) — no need to drop
-- them.


-- >>>>>>>>>> 39_production_approval_fixes.sql >>>>>>>>>>

-- ============================================================================
-- PHASE 9: Production Approval + Calculation Forensic Fix Round
-- Fixes confirmed findings from APPROVAL_CALCULATION_AUDIT.md (v1, score 61/100)
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- ----------------------------------------------------------------------------
-- FIX 1 (🔴 CRITICAL): Tenants could self-approve by inserting an approval-
-- status column directly instead of it defaulting to pending. Every insert
-- policy below is tightened to require the neutral/pending value; the
-- existing "Owners …" insert/update policies are untouched (owners still
-- record/approve payments and requests exactly as before). Every decide/
-- update policy is also tightened to only allow acting on a row that is
-- still in its pending state, closing the "re-decide an already-decided
-- request" gap (approved→rejected, rejected→approved, duplicate approval).
-- ----------------------------------------------------------------------------

-- payments: tenant-submitted claims must land as pending_approval
drop policy if exists "Tenants submit own paid claims" on payments;
drop policy if exists "Tenants submit own paid claims" on payments;
create policy "Tenants submit own paid claims" on payments for insert
  with check (
    submitted_by_tenant = true
    and approval_status = 'pending_approval'
    and tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

-- payments: owner can only decide a payment that is still pending
-- (prevents duplicate-approval and approved<->rejected flips)
drop policy if exists "Owners update payments (approve/reject)" on payments;
drop policy if exists "Owners update payments (approve/reject)" on payments;
create policy "Owners update payments (approve/reject)" on payments for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and approval_status = 'pending_approval'
  );

-- leave_requests: tenant-submitted requests must land as pending
drop policy if exists "Tenants create own leave requests" on leave_requests;
drop policy if exists "Tenants create own leave requests" on leave_requests;
create policy "Tenants create own leave requests" on leave_requests for insert
  with check (
    (
      tenant_id in (select id from tenants where auth_user_id = auth.uid())
      and status = 'pending'
    )
    or owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide leave requests" on leave_requests;
drop policy if exists "Owners decide leave requests" on leave_requests;
create policy "Owners decide leave requests" on leave_requests for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and status = 'pending'
  );

-- rent_extension_requests: same shape
drop policy if exists "Tenants create own rent extension requests" on rent_extension_requests;
drop policy if exists "Tenants create own rent extension requests" on rent_extension_requests;
create policy "Tenants create own rent extension requests" on rent_extension_requests for insert
  with check (
    (
      tenant_id in (select id from tenants where auth_user_id = auth.uid())
      and status = 'pending'
    )
    or owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide rent extension requests" on rent_extension_requests;
drop policy if exists "Owners decide rent extension requests" on rent_extension_requests;
create policy "Owners decide rent extension requests" on rent_extension_requests for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and status = 'pending'
  );

-- move_out_requests: same shape. Owner-controlled downstream states
-- ('approved' triggers setTenantLeaving in app code) can now only ever be
-- reached by an owner, never by the tenant's own insert.
drop policy if exists "Tenants create own move-out requests" on move_out_requests;
drop policy if exists "Tenants create own move-out requests" on move_out_requests;
create policy "Tenants create own move-out requests" on move_out_requests for insert
  with check (
    (
      tenant_id in (select id from tenants where auth_user_id = auth.uid())
      and status = 'pending'
    )
    or owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide move-out requests" on move_out_requests;
drop policy if exists "Owners decide move-out requests" on move_out_requests;
create policy "Owners decide move-out requests" on move_out_requests for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and status = 'pending'
  );

-- profile_update_requests: same shape
drop policy if exists "Tenants create own profile update requests" on profile_update_requests;
drop policy if exists "Tenants create own profile update requests" on profile_update_requests;
create policy "Tenants create own profile update requests" on profile_update_requests for insert
  with check (
    (
      tenant_id in (select id from tenants where auth_user_id = auth.uid())
      and status = 'pending'
    )
    or owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide profile update requests" on profile_update_requests;
drop policy if exists "Owners decide profile update requests" on profile_update_requests;
create policy "Owners decide profile update requests" on profile_update_requests for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and status = 'pending'
  );

-- ----------------------------------------------------------------------------
-- FIX 2 (🟠 HIGH): Deposit refund + deductions could together exceed the
-- deposit actually held (only refund-vs-paid was ever checked). Enforced
-- here at the database level as a trigger (in addition to the client-side
-- check added in the Owner Tenants page), since deduction items live in a
-- jsonb column and can't be expressed as a plain CHECK constraint.
-- ----------------------------------------------------------------------------
create or replace function prevent_deposit_over_settlement() returns trigger as $$
declare
  deduction_total numeric := 0;
begin
  select coalesce(sum((item->>'amount')::numeric), 0)
    into deduction_total
    from jsonb_array_elements(coalesce(new.deposit_deduction_items, '[]'::jsonb)) as item;

  if new.deposit_refunded + deduction_total > new.deposit_paid then
    raise exception 'Deposit refund (%) + deductions (%) cannot exceed deposit paid (%)',
      new.deposit_refunded, deduction_total, new.deposit_paid;
  end if;

  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_prevent_deposit_over_settlement on tenants;
create trigger trg_prevent_deposit_over_settlement
  before insert or update on tenants
  for each row execute function prevent_deposit_over_settlement();

-- ----------------------------------------------------------------------------
-- FIX 3 (🟡 MEDIUM): Late fee was folded into the rent amount with no way
-- to distinguish it in income reports. Additive, nullable column — existing
-- rows are unaffected (defaults to 0), no existing calculation changes.
-- ----------------------------------------------------------------------------
alter table payments add column if not exists late_fee_amount numeric(10,2) not null default 0;

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 40_fix_tenant_onboarding_self_update.sql >>>>>>>>>>

-- ============================================================================
-- FIX: Tenant onboarding form submission fails with
--   "Cannot coerce the result to a single JSON object"
--
-- ROOT CAUSE: `07_critical_security_fix.sql` removed the tenants UPDATE
-- policy's "tenants can update own row" clause entirely, on the stated
-- assumption that "the app never legitimately needs this." That assumption
-- was wrong: three functions in src/lib/supabase/queries.ts —
-- markOnboardingPasswordChanged, markOnboardingDraftStarted, and
-- submitOnboardingProfile — are all called BY the tenant themselves
-- (from the onboarding wizard shown in the screenshot) and all update the
-- tenant's own `tenants` row (`onboarding_status`, `pending_profile`).
-- Since 07_critical_security_fix.sql, that UPDATE has matched zero rows
-- under RLS every time; the subsequent `.select().single()` then finds
-- zero rows and PostgREST throws exactly the error in the screenshot
-- (PGRST116 — "Cannot coerce the result to a single JSON object").
--
-- FIX: restore the tenant's ability to update their own row, but — unlike
-- the pre-07 version, which had NO column restriction and was the actual
-- security hole — lock it down with a trigger that allows a
-- tenant-initiated update to touch ONLY `pending_profile` and
-- `onboarding_status`, and only ever move `onboarding_status` to a value
-- a tenant is legitimately allowed to set themselves
-- (password_changed / draft / submitted / resubmitted) — never
-- `approved`, `correction_requested`, or `invitation_created`, all of
-- which stay owner-only. This closes the same self-approval class of bug
-- fixed elsewhere in this round (payments/leave/extension/move-out),
-- applied here to the one place it was missed, while actually restoring
-- the broken feature instead of leaving it broken.
--
-- Run this in Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================================

-- ---- Column-level lock: tenant self-updates may only touch the two
-- onboarding-wizard fields, and onboarding_status only to a tenant-legal
-- value. Robust to future columns — allowlists by key, not blocklists. ----
create or replace function prevent_tenant_self_update_overreach() returns trigger as $$
declare
  old_j jsonb := to_jsonb(old);
  new_j jsonb := to_jsonb(new);
  allowed_keys text[] := array['pending_profile', 'onboarding_status'];
  k text;
begin
  -- Only constrains updates performed as the tenant themselves (their own
  -- row, matched by auth_user_id). Owner/super_admin updates continue to
  -- go through the same policy's owns_property()/super_admin clause below
  -- and are untouched by this trigger.
  if old.auth_user_id is not null and old.auth_user_id = auth.uid() then
    for k in select jsonb_object_keys(old_j) loop
      if k <> all(allowed_keys) and old_j->k is distinct from new_j->k then
        raise exception 'You are not allowed to change % yourself — ask your owner', k;
      end if;
    end loop;

    if new.onboarding_status is distinct from old.onboarding_status
       and new.onboarding_status not in ('password_changed', 'draft', 'submitted', 'resubmitted') then
      raise exception 'You are not allowed to set onboarding status to %', new.onboarding_status;
    end if;
  end if;

  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_prevent_tenant_self_update_overreach on tenants;
create trigger trg_prevent_tenant_self_update_overreach
  before update on tenants
  for each row execute function prevent_tenant_self_update_overreach();

-- ---- RLS: restore the tenant's own-row UPDATE grant ----
drop policy if exists "Owners update tenants" on tenants;
drop policy if exists "Owners update tenants, tenants update own row" on tenants;
create policy "Owners update tenants, tenants update own row" on tenants for update
  using (owns_property(property_id) or get_my_role() = 'super_admin' or auth_user_id = auth.uid());

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 41_fix_approval_update_with_check.sql >>>>>>>>>>

-- ============================================================================
-- FIX: Owner approve/reject fails with "You don't have permission to do that"
--
-- ROOT CAUSE: 39_production_approval_fixes.sql created the five owner-decide
-- UPDATE policies with only a USING clause that included the pending-state
-- check (e.g. `and approval_status = 'pending_approval'`). For UPDATE
-- policies, when no WITH CHECK is given Postgres reuses the USING expression
-- to validate the NEW row too. The new row has status 'approved'/'rejected',
-- so it can never satisfy "status = pending" and every approve/reject was
-- rejected by RLS — the exact error owners saw.
--
-- FIX: keep USING (only a still-pending row can be decided — this is what
-- blocks re-deciding an already-decided request) and add an explicit
-- WITH CHECK that only verifies ownership, so the row is allowed to move
-- OUT of pending. Run in Supabase Dashboard -> SQL Editor. Idempotent.
-- ============================================================================

drop policy if exists "Owners update payments (approve/reject)" on payments;
drop policy if exists "Owners update payments (approve/reject)" on payments;
create policy "Owners update payments (approve/reject)" on payments for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and approval_status = 'pending_approval'
  )
  with check (
    owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide leave requests" on leave_requests;
drop policy if exists "Owners decide leave requests" on leave_requests;
create policy "Owners decide leave requests" on leave_requests for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and status = 'pending'
  )
  with check (
    owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide rent extension requests" on rent_extension_requests;
drop policy if exists "Owners decide rent extension requests" on rent_extension_requests;
create policy "Owners decide rent extension requests" on rent_extension_requests for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and status = 'pending'
  )
  with check (
    owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide move-out requests" on move_out_requests;
drop policy if exists "Owners decide move-out requests" on move_out_requests;
create policy "Owners decide move-out requests" on move_out_requests for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and status = 'pending'
  )
  with check (
    owns_property(property_id) or get_my_role() = 'super_admin'
  );

drop policy if exists "Owners decide profile update requests" on profile_update_requests;
drop policy if exists "Owners decide profile update requests" on profile_update_requests;
create policy "Owners decide profile update requests" on profile_update_requests for update
  using (
    (owns_property(property_id) or get_my_role() = 'super_admin')
    and status = 'pending'
  )
  with check (
    owns_property(property_id) or get_my_role() = 'super_admin'
  );

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 42_restrict_tenant_documents_listing.sql >>>>>>>>>>

-- ============================================================================
-- SECURITY: stop anyone from LISTING/enumerating KYC documents
--
-- 38_fix_qr_join_tenant_insert_rls.sql made the `tenant-documents` bucket
-- public AND added a SELECT policy on storage.objects for anon+authenticated
-- covering the whole bucket. That bucket holds Aadhaar/PAN/photos/agreements.
-- The migration's own comment reasons that UUID filenames make files
-- unguessable — true for guessing, but the open SELECT policy lets anyone
-- with the public anon key (it ships in the browser bundle) call the Storage
-- list API and read every object path, then download each file.
--
-- The app only ever does upload() and getPublicUrl() on this bucket (checked
-- in src/), and public-bucket URLs are served without any SELECT policy, so
-- this policy is not needed for anything to work. Dropping it removes the
-- enumeration hole without breaking uploads or existing document links.
--
-- NOT fixed here: the bucket is still public, so anyone who already HAS a
-- document URL can open it. Closing that fully means a private bucket +
-- signed URLs (code change in the join form, onboarding wizard and every
-- place documents are displayed) — a separate, larger change.
--
-- Rollback if something unexpectedly breaks:
--   create policy "Public can view tenant documents" on storage.objects
--     for select to anon, authenticated using (bucket_id = 'tenant-documents');
-- ============================================================================

drop policy if exists "Public can view tenant documents" on storage.objects;


-- >>>>>>>>>> 43_fix_utility_bill_tenant_overreach.sql >>>>>>>>>>

-- ============================================================================
-- SECURITY: tenant could self-approve a utility bill AND tamper with its
-- amount — the same self-approval bug class already fixed for payments,
-- leave, extension, and move-out requests in 39_production_approval_fixes.sql
-- and 41_fix_approval_update_with_check.sql, but this table was never
-- audited and had an even worse version of the same gap.
--
-- ROOT CAUSE: "Tenants submit own bill payment claims" (09_CATCH_UP_ALL.sql)
-- only checked row ownership (tenant_id matches the caller) on UPDATE — it
-- never restricted which columns could change or what `status` could be set
-- to. A tenant could call:
--   update utility_bills set status = 'paid', amount = 0 where id = <own bill>
-- and it would pass RLS, since ownership never changes. This both bypasses
-- owner approval AND lets a tenant reduce the amount they owe.
--
-- FIX (two layers, same pattern used for the other approval tables):
-- 1. RLS: USING now also requires the row still be 'pending' (blocks
--    re-claiming an already-decided bill); WITH CHECK only re-verifies
--    ownership, not status — written this way deliberately (not reusing
--    USING as the implicit check) to avoid the exact mistake fixed in
--    migration 41.
-- 2. A column-allowlist trigger (mirrors prevent_tenant_self_update_overreach
--    from 40_fix_tenant_onboarding_self_update.sql): a tenant-initiated
--    update may only touch status/submitted_by_tenant/tenant_note/method,
--    and status may only move to 'pending_approval' — never 'paid'. Owner
--    updates (via approveBill, a different auth.uid()) are untouched by
--    this trigger.
--
-- Run in Supabase Dashboard -> SQL Editor. Idempotent.
-- ============================================================================

drop policy if exists "Tenants submit own bill payment claims" on utility_bills;
drop policy if exists "Tenants submit own bill payment claims" on utility_bills;
create policy "Tenants submit own bill payment claims" on utility_bills for update
  using (
    tenant_id in (select id from tenants where auth_user_id = auth.uid())
    and status = 'pending'
  )
  with check (
    tenant_id in (select id from tenants where auth_user_id = auth.uid())
  );

create or replace function prevent_tenant_bill_overreach() returns trigger as $$
declare
  old_j jsonb := to_jsonb(old);
  new_j jsonb := to_jsonb(new);
  allowed_keys text[] := array['status', 'submitted_by_tenant', 'tenant_note', 'method'];
  k text;
begin
  -- Only constrains updates performed as the tenant who owns this bill.
  -- Owner updates (approveBill, etc.) go through the separate "Owners
  -- manage utility bills" policy and a different auth.uid(), so they never
  -- match this condition and are untouched by this trigger.
  if old.tenant_id in (select id from tenants where auth_user_id = auth.uid()) then
    for k in select jsonb_object_keys(old_j) loop
      if k <> all(allowed_keys) and old_j->k is distinct from new_j->k then
        raise exception 'You are not allowed to change % yourself — ask your owner', k;
      end if;
    end loop;

    if new.status is distinct from old.status and new.status::text <> 'pending_approval' then
      raise exception 'You are not allowed to set this bill''s status to %', new.status;
    end if;
  end if;

  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_prevent_tenant_bill_overreach on utility_bills;
create trigger trg_prevent_tenant_bill_overreach
  before update on utility_bills
  for each row execute function prevent_tenant_bill_overreach();

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 44_restrict_agreement_insert_status.sql >>>>>>>>>>

-- ============================================================================
-- HARDENING (low severity): QR-join agreement insert didn't restrict `status`
--
-- "Public can submit agreement with QR join" (10_pg_agreements.sql) only
-- checked that tenant_id belonged to a pending_approval, QR-joined tenant —
-- it never restricted the `status` column being inserted. The app's own
-- insert (src/app/(auth)/join/[slug]/page.tsx) never sets status explicitly
-- (relies on the 'pending' default), so this was never reachable through
-- normal use, but a direct API call could insert status: 'signed' or
-- 'active' without actually completing the real signing flow.
--
-- Checked actual impact before fixing: agreement.status only gates a
-- tenant-side renewal-reminder banner (src/app/(tenant)/portal/page.tsx) —
-- no owner-side code treats status='signed' as "already verified, skip
-- review" — so this was never a serious vulnerability the way the
-- payments/bills ones were. Fixing anyway for defense in depth, same as
-- every other insert policy touched this session.
--
-- Run in Supabase Dashboard -> SQL Editor. Idempotent.
-- ============================================================================

drop policy if exists "Public can submit agreement with QR join" on agreements;
drop policy if exists "Public can submit agreement with QR join" on agreements;
create policy "Public can submit agreement with QR join" on agreements for insert
  with check (
    tenant_id in (select id from tenants where status = 'pending_approval' and submitted_via = 'qr_link')
    and status = 'pending'
  );

-- ============================================================================
-- DONE
-- ============================================================================


-- >>>>>>>>>> 45_cashfree_payments.sql >>>>>>>>>>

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


-- >>>>>>>>>> 46_upi_utr_screenshot.sql >>>>>>>>>>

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


-- >>>>>>>>>> 47_screenshot_hash.sql >>>>>>>>>>

-- ============================================================================
-- 47: Block re-using the same payment screenshot (free anti-fraud signal)
-- Run after 46. Additive & idempotent.
-- ============================================================================
alter table payments add column if not exists screenshot_hash text;   -- SHA-256 of the uploaded image file

-- The same screenshot file can back only ONE pending/approved payment.
create unique index if not exists payments_screenshot_hash_active_uidx
  on payments (screenshot_hash) where screenshot_hash is not null and approval_status <> 'rejected';

-- Early check for the UI (true/false only — no row data).
create or replace function screenshot_already_used(p_hash text) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from payments where screenshot_hash = lower(p_hash) and approval_status <> 'rejected');
$$;
revoke all on function screenshot_already_used(text) from public, anon;
grant execute on function screenshot_already_used(text) to authenticated;

-- Normalise to lowercase hex so the unique index can't be dodged with upper/lower case.
create or replace function payments_prepare_hash() returns trigger language plpgsql as $$
begin
  if new.screenshot_hash is not null then new.screenshot_hash := lower(btrim(new.screenshot_hash)); end if;
  return new;
end $$;
drop trigger if exists payments_prepare_hash_trg on payments;
create trigger payments_prepare_hash_trg before insert or update on payments
  for each row execute function payments_prepare_hash();


-- >>>>>>>>>> 48_auto_rent_reminders.sql >>>>>>>>>>

-- ============================================================================
-- 48: Automatic rent reminders (daily cron). Additive & idempotent.
-- Extends the existing Communication Engine (communication_settings) — nothing is replaced.
-- ============================================================================
alter table communication_settings add column if not exists auto_reminders_enabled boolean not null default false;
alter table communication_settings add column if not exists auto_before_days int not null default 3;
alter table communication_settings add column if not exists auto_on_due boolean not null default true;
alter table communication_settings add column if not exists auto_overdue_days int[] not null default '{1,3,7}';
alter table communication_settings add column if not exists last_auto_run_at timestamptz;

alter table communication_settings drop constraint if exists communication_settings_auto_before_chk;
alter table communication_settings add constraint communication_settings_auto_before_chk check (auto_before_days between 0 and 15);

-- One row per (tenant, month, stage): guarantees a tenant is never reminded twice for the same
-- stage even if the cron job retries or two runs overlap (the row is claimed BEFORE sending).
create table if not exists auto_reminder_log (
  id              uuid primary key default uuid_generate_v4(),
  property_id     uuid not null references properties(id) on delete cascade,
  tenant_id       uuid not null references tenants(id) on delete cascade,
  for_month       text not null,
  stage           text not null,                 -- before | due | overdue_<n>
  push_sent       boolean not null default false,
  queued_whatsapp boolean not null default false,
  skipped         boolean not null default false,
  created_at      timestamptz not null default now(),
  unique (tenant_id, for_month, stage)
);
create index if not exists auto_reminder_log_property_idx on auto_reminder_log (property_id, created_at desc);
alter table auto_reminder_log enable row level security;
drop policy if exists "Owners view own reminder log" on auto_reminder_log;
drop policy if exists "Owners view own reminder log" on auto_reminder_log;
create policy "Owners view own reminder log" on auto_reminder_log for select
  using (owns_property(property_id) or get_my_role() = 'super_admin');
-- (no write policies: only the server's service role writes)


-- >>>>>>>>>> 49_move_in_checklist.sql >>>>>>>>>>

-- ============================================================================
-- 49: Move-in checklist (room inventory + photos). Additive & idempotent.
-- Owner builds it → shares → tenant reviews & acknowledges (RPC only).
-- ============================================================================
create table if not exists move_in_checklists (
  id              uuid primary key default uuid_generate_v4(),
  tenant_id       uuid not null unique references tenants(id) on delete cascade,
  property_id     uuid not null references properties(id) on delete cascade,
  room_label      text,
  status          text not null default 'draft' check (status in ('draft', 'shared', 'acknowledged')),
  owner_notes     text,
  shared_at       timestamptz,
  acknowledged_at timestamptz,
  tenant_note     text,
  tenant_remarks  jsonb not null default '{}'::jsonb,     -- { "<item_id>": "what doesn't match" }
  created_by      uuid references profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create table if not exists move_in_items (
  id           uuid primary key default uuid_generate_v4(),
  checklist_id uuid not null references move_in_checklists(id) on delete cascade,
  sort_order   int not null default 0,
  name         text not null,
  quantity     int not null default 1 check (quantity >= 0),
  condition    text not null default 'good' check (condition in ('new', 'good', 'fair', 'damaged', 'missing')),
  notes        text,
  photo_paths  text[] not null default '{}',               -- Storage paths in bucket 'move-in-photos'
  created_at   timestamptz not null default now()
);
create index if not exists move_in_items_checklist_idx on move_in_items (checklist_id, sort_order);
create index if not exists move_in_checklists_property_idx on move_in_checklists (property_id);

alter table move_in_checklists enable row level security;
alter table move_in_items enable row level security;

drop policy if exists "Owners manage move-in checklists" on move_in_checklists;
drop policy if exists "Owners manage move-in checklists" on move_in_checklists;
create policy "Owners manage move-in checklists" on move_in_checklists for all
  using (owns_property(property_id) or get_my_role() = 'super_admin')
  with check (owns_property(property_id) or get_my_role() = 'super_admin');

-- Tenants may only READ their own checklist, and only after the owner shared it.
drop policy if exists "Tenants read shared checklist" on move_in_checklists;
drop policy if exists "Tenants read shared checklist" on move_in_checklists;
create policy "Tenants read shared checklist" on move_in_checklists for select
  using (status <> 'draft' and tenant_id in (select id from tenants where auth_user_id = auth.uid()));

drop policy if exists "Owners manage move-in items" on move_in_items;
drop policy if exists "Owners manage move-in items" on move_in_items;
create policy "Owners manage move-in items" on move_in_items for all
  using (exists (select 1 from move_in_checklists c where c.id = checklist_id and (owns_property(c.property_id) or get_my_role() = 'super_admin')))
  with check (exists (select 1 from move_in_checklists c where c.id = checklist_id and (owns_property(c.property_id) or get_my_role() = 'super_admin')));

drop policy if exists "Tenants read shared items" on move_in_items;
drop policy if exists "Tenants read shared items" on move_in_items;
create policy "Tenants read shared items" on move_in_items for select
  using (exists (
    select 1 from move_in_checklists c
    where c.id = checklist_id and c.status <> 'draft'
      and c.tenant_id in (select id from tenants where auth_user_id = auth.uid())
  ));

-- An acknowledged checklist is a signed record: items can't be silently changed.
-- The owner must "Reopen" it (status → draft, acknowledgement cleared) before editing.
create or replace function move_in_items_lock() returns trigger language plpgsql as $$
declare v_status text; v_id uuid;
begin
  -- Cascades (e.g. deleting a tenant/property) run at trigger depth > 1 and must never be blocked.
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  v_id := coalesce(new.checklist_id, old.checklist_id);
  select status into v_status from move_in_checklists where id = v_id;
  if v_status = 'acknowledged' then
    raise exception 'This checklist was acknowledged by the tenant. Reopen it to make changes.';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists move_in_items_lock_trg on move_in_items;
create trigger move_in_items_lock_trg before insert or update or delete on move_in_items
  for each row execute function move_in_items_lock();

-- Tenant acknowledgement — the ONLY way a tenant changes a checklist (RLS gives them no UPDATE).
create or replace function acknowledge_move_in_checklist(p_checklist_id uuid, p_note text, p_remarks jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  update move_in_checklists c
     set status = 'acknowledged', acknowledged_at = now(),
         tenant_note = nullif(btrim(coalesce(p_note, '')), ''),
         tenant_remarks = coalesce(p_remarks, '{}'::jsonb), updated_at = now()
   where c.id = p_checklist_id and c.status = 'shared'
     and c.tenant_id in (select id from tenants where auth_user_id = auth.uid());
  if not found then
    raise exception 'Checklist not available to acknowledge';
  end if;
end $$;
revoke all on function acknowledge_move_in_checklist(uuid, text, jsonb) from public, anon;
grant execute on function acknowledge_move_in_checklist(uuid, text, jsonb) to authenticated;

-- Photos: private bucket, paths = <property_id>/<tenant_id>/<checklist_id>/<file>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('move-in-photos', 'move-in-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "move_in_photos_owner_all" on storage.objects;
drop policy if exists "move_in_photos_owner_all" on storage.objects;
create policy "move_in_photos_owner_all" on storage.objects for all
  using (bucket_id = 'move-in-photos' and owns_property_from_path(name))
  with check (bucket_id = 'move-in-photos' and owns_property_from_path(name));

drop policy if exists "move_in_photos_tenant_read" on storage.objects;
drop policy if exists "move_in_photos_tenant_read" on storage.objects;
create policy "move_in_photos_tenant_read" on storage.objects for select
  using (
    bucket_id = 'move-in-photos'
    and exists (
      select 1 from tenants t
      join move_in_checklists c on c.tenant_id = t.id and c.status <> 'draft'
      where t.auth_user_id = auth.uid()
        and t.id::text = (string_to_array(name, '/'))[2]
        and t.property_id::text = (string_to_array(name, '/'))[1]
    )
  );


-- >>>>>>>>>> 50_digital_tenant_register.sql >>>>>>>>>>

-- ============================================================================
-- 50: Digital Tenant Register (hotel-style guest register for PGs)
-- Additive & idempotent. Reuses `tenants` as the source of truth for name, phone,
-- address, emergency contact, room and dates; adds consent, ID proof (masked),
-- private documents, check-in/check-out history and an audit trail.
-- This is a RECORD-KEEPING feature — not a police verification certificate.
-- ============================================================================

-- 1. Register profile (1:1 with tenants) — ID proof meta, private document paths, consent
create table if not exists tenant_register (
  tenant_id            uuid primary key references tenants(id) on delete cascade,
  property_id          uuid not null references properties(id) on delete cascade,
  id_proof_type        text check (id_proof_type in ('aadhaar_masked','voter_id','driving_licence','passport','pan','college_id','office_id','other')),
  id_number_last4      text check (id_number_last4 is null or id_number_last4 ~ '^[A-Za-z0-9]{3,6}$'),   -- NEVER the full number
  id_proof_front_path  text,        -- private bucket 'tenant-register-docs'
  id_proof_back_path   text,
  photo_path           text,
  occupation           text,
  organisation         text,
  consent_given        boolean not null default false,
  consent_at           timestamptz,
  consent_version      text,
  consent_method       text check (consent_method in ('in_person','tenant_portal')),
  consent_signed_name  text,
  consent_recorded_by  uuid references profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  -- Masked Aadhaar = exactly the last 4 digits.
  constraint tenant_register_aadhaar_last4 check (id_proof_type is distinct from 'aadhaar_masked' or id_number_last4 is null or id_number_last4 ~ '^[0-9]{4}$'),
  -- DATABASE-LEVEL CONSENT RULE: no document/photo path can exist without recorded consent.
  constraint tenant_register_docs_need_consent check (consent_given or (id_proof_front_path is null and id_proof_back_path is null and photo_path is null))
);
create index if not exists tenant_register_property_idx on tenant_register (property_id);

-- 2. Stays: one row per period of residence (history survives check-out)
create table if not exists tenant_stays (
  id                uuid primary key default uuid_generate_v4(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  property_id       uuid not null references properties(id) on delete cascade,
  room_id           uuid references rooms(id) on delete set null,
  room_label        text,
  bed_label         text,
  check_in_date     date not null,
  expected_check_out date,
  check_out_date    date,
  check_out_reason  text,
  status            text not null default 'active' check (status in ('active','checked_out')),
  created_at        timestamptz not null default now()
);
create unique index if not exists tenant_stays_one_open_uidx on tenant_stays (tenant_id) where status = 'active';
create index if not exists tenant_stays_property_idx on tenant_stays (property_id, check_in_date desc);

-- 3. Append-only activity log
create table if not exists tenant_register_events (
  id          uuid primary key default uuid_generate_v4(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  property_id uuid not null references properties(id) on delete cascade,
  event_type  text not null,   -- check_in | check_out | room_change | details_updated | consent_recorded | document_added | document_removed | record_downloaded
  details     jsonb not null default '{}'::jsonb,
  actor_id    uuid,
  created_at  timestamptz not null default now()
);
create index if not exists tenant_register_events_tenant_idx on tenant_register_events (tenant_id, created_at desc);

-- 4. Keep stays in sync automatically from the EXISTING tenant flows (no app code has to change):
--    status → active/leaving  = check-in   |   status → left = check-out   |   room/bed change = logged
create or replace function register_sync_stay() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_room text; v_old_room text; v_open uuid;
begin
  select room_number into v_room from rooms where id = new.room_id;

  if tg_op = 'INSERT' then
    if new.status in ('active', 'leaving') then
      insert into tenant_stays (tenant_id, property_id, room_id, room_label, bed_label, check_in_date, expected_check_out)
      values (new.id, new.property_id, new.room_id, v_room, new.bed_label, new.joining_date, new.leaving_date);
      insert into tenant_register_events (tenant_id, property_id, event_type, details, actor_id)
      values (new.id, new.property_id, 'check_in', jsonb_build_object('room', v_room, 'date', new.joining_date), auth.uid());
    end if;
    return new;
  end if;

  select id into v_open from tenant_stays where tenant_id = new.id and status = 'active';

  if new.status in ('active', 'leaving') and old.status not in ('active', 'leaving') and v_open is null then
    insert into tenant_stays (tenant_id, property_id, room_id, room_label, bed_label, check_in_date, expected_check_out)
    values (new.id, new.property_id, new.room_id, v_room, new.bed_label, new.joining_date, new.leaving_date);
    insert into tenant_register_events (tenant_id, property_id, event_type, details, actor_id)
    values (new.id, new.property_id, 'check_in', jsonb_build_object('room', v_room, 'date', new.joining_date), auth.uid());

  elsif new.status = 'left' and old.status is distinct from 'left' then
    update tenant_stays set status = 'checked_out', check_out_date = coalesce(new.leaving_date, current_date)
     where tenant_id = new.id and status = 'active';
    insert into tenant_register_events (tenant_id, property_id, event_type, details, actor_id)
    values (new.id, new.property_id, 'check_out', jsonb_build_object('date', coalesce(new.leaving_date, current_date)), auth.uid());

  elsif v_open is not null then
    if new.room_id is distinct from old.room_id or new.bed_label is distinct from old.bed_label then
      select room_number into v_old_room from rooms where id = old.room_id;
      update tenant_stays set room_id = new.room_id, room_label = v_room, bed_label = new.bed_label where id = v_open;
      insert into tenant_register_events (tenant_id, property_id, event_type, details, actor_id)
      values (new.id, new.property_id, 'room_change', jsonb_build_object('from', v_old_room, 'to', v_room, 'bed', new.bed_label), auth.uid());
    end if;
    if new.leaving_date is distinct from old.leaving_date then
      update tenant_stays set expected_check_out = new.leaving_date where id = v_open;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tenants_register_sync on tenants;
create trigger tenants_register_sync after insert or update on tenants
  for each row execute function register_sync_stay();

-- 5. Back-fill history for tenants that already exist (once; safe to re-run)
insert into tenant_stays (tenant_id, property_id, room_id, room_label, bed_label, check_in_date, check_out_date, status)
select t.id, t.property_id, t.room_id, r.room_number, t.bed_label, t.joining_date,
       case when t.status = 'left' then coalesce(t.leaving_date, current_date) end,
       case when t.status = 'left' then 'checked_out' else 'active' end
from tenants t left join rooms r on r.id = t.room_id
where t.status in ('active', 'leaving', 'left')
  and not exists (select 1 from tenant_stays s where s.tenant_id = t.id);

-- 6. RLS — owners manage only their own properties; tenants can only READ their own register/stays.
alter table tenant_register enable row level security;
alter table tenant_stays enable row level security;
alter table tenant_register_events enable row level security;

drop policy if exists "Owners manage register" on tenant_register;
drop policy if exists "Owners manage register" on tenant_register;
create policy "Owners manage register" on tenant_register for all
  using (owns_property(property_id) or get_my_role() = 'super_admin')
  with check (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Tenants read own register" on tenant_register;
drop policy if exists "Tenants read own register" on tenant_register;
create policy "Tenants read own register" on tenant_register for select
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

drop policy if exists "Owners manage stays" on tenant_stays;
drop policy if exists "Owners manage stays" on tenant_stays;
create policy "Owners manage stays" on tenant_stays for all
  using (owns_property(property_id) or get_my_role() = 'super_admin')
  with check (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Tenants read own stays" on tenant_stays;
drop policy if exists "Tenants read own stays" on tenant_stays;
create policy "Tenants read own stays" on tenant_stays for select
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

-- events: owners can read + append, never edit/delete (audit trail)
drop policy if exists "Owners read register events" on tenant_register_events;
drop policy if exists "Owners read register events" on tenant_register_events;
create policy "Owners read register events" on tenant_register_events for select
  using (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Owners add register events" on tenant_register_events;
drop policy if exists "Owners add register events" on tenant_register_events;
create policy "Owners add register events" on tenant_register_events for insert
  with check (owns_property(property_id) or get_my_role() = 'super_admin');

-- 7. PRIVATE document bucket (the older `tenant-documents` bucket is public — this one is NOT).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenant-register-docs', 'tenant-register-docs', false, 8388608, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false;

-- paths: <property_id>/<tenant_id>/<kind>-<random>.<ext>
drop policy if exists "register_docs_owner_select" on storage.objects;
drop policy if exists "register_docs_owner_select" on storage.objects;
create policy "register_docs_owner_select" on storage.objects for select
  using (bucket_id = 'tenant-register-docs' and (owns_property_from_path(name) or get_my_role() = 'super_admin'));

-- Upload only into your own property AND only when consent was already recorded for that tenant.
drop policy if exists "register_docs_owner_insert" on storage.objects;
drop policy if exists "register_docs_owner_insert" on storage.objects;
create policy "register_docs_owner_insert" on storage.objects for insert
  with check (
    bucket_id = 'tenant-register-docs' and owns_property_from_path(name)
    and exists (
      select 1 from tenant_register r
      where r.tenant_id::text = (string_to_array(name, '/'))[2] and r.consent_given
    )
  );

drop policy if exists "register_docs_owner_delete" on storage.objects;
drop policy if exists "register_docs_owner_delete" on storage.objects;
create policy "register_docs_owner_delete" on storage.objects for delete
  using (bucket_id = 'tenant-register-docs' and owns_property_from_path(name));

drop policy if exists "register_docs_tenant_select" on storage.objects;
drop policy if exists "register_docs_tenant_select" on storage.objects;
create policy "register_docs_tenant_select" on storage.objects for select
  using (bucket_id = 'tenant-register-docs' and tenant_owns_path(name));


commit;
