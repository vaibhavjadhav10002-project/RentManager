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
