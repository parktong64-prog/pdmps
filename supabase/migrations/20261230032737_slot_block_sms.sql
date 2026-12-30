-- Provision the single login UUID and SMS destination separately, never in source.
create table public.slot_block_sms (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null references auth.users(id),
  phone text not null check (phone ~ '^010[0-9]{8}$'),
  revision uuid not null default gen_random_uuid(),
  challenge uuid,
  code_mac text,
  attempts integer not null default 0 check (attempts between 0 and 5),
  sent_at timestamptz,
  window_start timestamptz,
  sends integer not null default 0 check (sends between 0 and 30)
);
alter table public.slot_block_sms enable row level security;
revoke all on public.slot_block_sms from public, anon, authenticated, service_role;
grant select, update (revision, challenge, code_mac, attempts, sent_at, window_start, sends)
  on public.slot_block_sms to service_role;

-- All slot writes (including checkout and reopening) go through server actions.
revoke insert, update, delete, truncate on public.reservation_slots from public, anon, authenticated;
