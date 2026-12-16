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
create policy "Owners view own reminder log" on auto_reminder_log for select
  using (owns_property(property_id) or get_my_role() = 'super_admin');
-- (no write policies: only the server's service role writes)
