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
create policy "Owners manage move-in checklists" on move_in_checklists for all
  using (owns_property(property_id) or get_my_role() = 'super_admin')
  with check (owns_property(property_id) or get_my_role() = 'super_admin');

-- Tenants may only READ their own checklist, and only after the owner shared it.
drop policy if exists "Tenants read shared checklist" on move_in_checklists;
create policy "Tenants read shared checklist" on move_in_checklists for select
  using (status <> 'draft' and tenant_id in (select id from tenants where auth_user_id = auth.uid()));

drop policy if exists "Owners manage move-in items" on move_in_items;
create policy "Owners manage move-in items" on move_in_items for all
  using (exists (select 1 from move_in_checklists c where c.id = checklist_id and (owns_property(c.property_id) or get_my_role() = 'super_admin')))
  with check (exists (select 1 from move_in_checklists c where c.id = checklist_id and (owns_property(c.property_id) or get_my_role() = 'super_admin')));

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
create policy "move_in_photos_owner_all" on storage.objects for all
  using (bucket_id = 'move-in-photos' and owns_property_from_path(name))
  with check (bucket_id = 'move-in-photos' and owns_property_from_path(name));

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
