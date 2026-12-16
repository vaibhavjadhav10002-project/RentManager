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
create policy "Owners manage register" on tenant_register for all
  using (owns_property(property_id) or get_my_role() = 'super_admin')
  with check (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Tenants read own register" on tenant_register;
create policy "Tenants read own register" on tenant_register for select
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

drop policy if exists "Owners manage stays" on tenant_stays;
create policy "Owners manage stays" on tenant_stays for all
  using (owns_property(property_id) or get_my_role() = 'super_admin')
  with check (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Tenants read own stays" on tenant_stays;
create policy "Tenants read own stays" on tenant_stays for select
  using (tenant_id in (select id from tenants where auth_user_id = auth.uid()));

-- events: owners can read + append, never edit/delete (audit trail)
drop policy if exists "Owners read register events" on tenant_register_events;
create policy "Owners read register events" on tenant_register_events for select
  using (owns_property(property_id) or get_my_role() = 'super_admin');
drop policy if exists "Owners add register events" on tenant_register_events;
create policy "Owners add register events" on tenant_register_events for insert
  with check (owns_property(property_id) or get_my_role() = 'super_admin');

-- 7. PRIVATE document bucket (the older `tenant-documents` bucket is public — this one is NOT).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenant-register-docs', 'tenant-register-docs', false, 8388608, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false;

-- paths: <property_id>/<tenant_id>/<kind>-<random>.<ext>
drop policy if exists "register_docs_owner_select" on storage.objects;
create policy "register_docs_owner_select" on storage.objects for select
  using (bucket_id = 'tenant-register-docs' and (owns_property_from_path(name) or get_my_role() = 'super_admin'));

-- Upload only into your own property AND only when consent was already recorded for that tenant.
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
create policy "register_docs_owner_delete" on storage.objects for delete
  using (bucket_id = 'tenant-register-docs' and owns_property_from_path(name));

drop policy if exists "register_docs_tenant_select" on storage.objects;
create policy "register_docs_tenant_select" on storage.objects for select
  using (bucket_id = 'tenant-register-docs' and tenant_owns_path(name));
