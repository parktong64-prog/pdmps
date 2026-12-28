-- Apply before deploying the matching app. No patient/payment rows are changed here.
-- Keep the existing slot uniqueness and unattempted-order cleanup semantics.
alter table public.reservations
  add column if not exists payment_confirmation_started_at timestamptz;

-- A durable claim is committed BEFORE calling the PG. NULL deadline alone is not
-- enough: an old worker may already have selected the order for deletion.
create or replace function public.guard_toss_confirmation_reservation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'pending_payment' and old.payment_confirmation_started_at is not null then
    if tg_op = 'DELETE' then
      raise exception 'Payment reconciliation required' using errcode = '55000';
    end if;
    if new.slot_id is distinct from old.slot_id
       or new.payment_confirmation_started_at is distinct from old.payment_confirmation_started_at
       or new.payment_deadline is distinct from old.payment_deadline
       or (new.status <> 'pending_payment' and not (
         new.status = 'confirmed' and exists (
           select 1 from public.payments p where p.reservation_id = old.id
             and p.type = 'deposit' and p.pg_provider = 'toss' and p.status = 'paid'
         )
       )) then
      raise exception 'Payment reconciliation required' using errcode = '55000';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger guard_toss_confirmation_reservation
before update or delete on public.reservations
for each row execute function public.guard_toss_confirmation_reservation();

create or replace function public.guard_toss_confirmation_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.reservations r where r.id = old.reservation_id
      and r.status = 'pending_payment' and r.payment_confirmation_started_at is not null) then
    raise exception 'Payment reconciliation required' using errcode = '55000';
  end if;
  return old;
end;
$$;
create trigger guard_toss_confirmation_payment
before delete on public.payments
for each row execute function public.guard_toss_confirmation_payment();

-- All new RPCs lock slot -> reservation -> payment. Also prevent a legacy admin
-- action from reopening/moving a slot while a PG response is outstanding.
create or replace function public.guard_toss_confirmation_slot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.status is distinct from old.status
      or new.start_at is distinct from old.start_at or new.staff_id is distinct from old.staff_id then
    perform 1 from public.reservations r where r.slot_id = old.id
      and r.status = 'pending_payment' and r.payment_confirmation_started_at is not null
      for update;
    if found then
      raise exception 'Payment reconciliation required' using errcode = '55000';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger guard_toss_confirmation_slot
before update or delete on public.reservation_slots
for each row execute function public.guard_toss_confirmation_slot();

create or replace function public.begin_toss_confirmation(
  p_order_id uuid, p_payment_key text, p_amount integer, p_currency text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations%rowtype;
  p public.payments%rowtype;
  v_slot uuid;
  v_slot_status text;
begin
  if p_payment_key is null or length(p_payment_key) = 0 or p_amount is null or p_amount <= 0
      or p_currency is null or p_currency not in ('KRW', 'USD') then return 'invalid'; end if;
  select slot_id into v_slot from public.reservations where id = p_order_id;
  select status into v_slot_status from public.reservation_slots where id = v_slot for update;
  select * into r from public.reservations where id = p_order_id for update;
  if not found or r.slot_id is distinct from v_slot then return 'missing'; end if;
  -- STRICT rejects ambiguous quotes; never guess the price of a legacy order.
  begin
    select * into strict p from public.payments where reservation_id = r.id
      and type = 'deposit' and pg_provider = 'toss' and status in ('pending', 'paid') for update;
  exception when no_data_found or too_many_rows then return 'invalid'; end;
  if p.amount is distinct from p_amount or p.currency is distinct from p_currency then return 'invalid'; end if;
  if r.status = 'confirmed' then
    if p.status = 'paid' and p.pg_transaction_id = p_payment_key and v_slot_status = 'booked'
      then return 'confirmed'; end if;
    return 'invalid';
  end if;
  if r.status <> 'pending_payment' or v_slot_status <> 'held' then return 'invalid'; end if;
  if p.status = 'paid' then
    if p.pg_transaction_id = p_payment_key then return 'paid'; end if;
    return 'invalid';
  end if;
  if r.payment_confirmation_started_at is not null then
    if p.pg_transaction_id = p_payment_key then return 'lookup'; end if;
    return 'invalid';
  end if;
  if r.payment_deadline is null or r.payment_deadline < now() - interval '5 minutes'
      or p.pg_transaction_id is not null then return 'expired'; end if;
  update public.reservations set payment_confirmation_started_at = now(), payment_deadline = null where id = r.id;
  update public.payments set pg_transaction_id = p_payment_key where id = p.id;
  return 'confirm';
end;
$$;

-- Called only after the server verifies PG order/key/amount/currency/status DONE.
-- A partial local write rolls back; retry can recover via the PG lookup.
create or replace function public.finish_toss_confirmation(
  p_order_id uuid, p_payment_key text, p_amount integer, p_currency text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations%rowtype;
  p public.payments%rowtype;
  v_slot uuid;
  v_slot_status text;
begin
  select slot_id into v_slot from public.reservations where id = p_order_id;
  select status into v_slot_status from public.reservation_slots where id = v_slot for update;
  select * into strict r from public.reservations where id = p_order_id for update;
  select * into strict p from public.payments where reservation_id = r.id
    and type = 'deposit' and pg_provider = 'toss' and status in ('pending', 'paid') for update;
  if r.slot_id is distinct from v_slot or p.amount is distinct from p_amount
      or p.currency is distinct from p_currency or p.pg_transaction_id is distinct from p_payment_key
      or p_payment_key is null then raise exception 'Payment mismatch'; end if;
  if r.status = 'confirmed' and p.status = 'paid' and v_slot_status = 'booked' then return false; end if;
  if r.status <> 'pending_payment' or v_slot_status <> 'held'
      or (r.payment_confirmation_started_at is null and p.status <> 'paid') then
    raise exception 'Reservation is not protected';
  end if;
  update public.payments set status = 'paid', paid_at = coalesce(paid_at, now()) where id = p.id;
  update public.reservations set status = 'confirmed', confirmed_at = now() where id = r.id;
  update public.reservation_slots set status = 'booked' where id = v_slot;
  return true;
end;
$$;

create or replace function public.cancel_unstarted_toss_reservation(p_order_id uuid, p_expired_only boolean default true)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations%rowtype;
  v_slot uuid;
  v_slot_status text;
begin
  select slot_id into v_slot from public.reservations where id = p_order_id;
  select status into v_slot_status from public.reservation_slots where id = v_slot for update;
  select * into r from public.reservations where id = p_order_id for update;
  if not found or r.slot_id is distinct from v_slot or r.status <> 'pending_payment'
      or r.payment_confirmation_started_at is not null or r.payment_deadline is null
      or v_slot_status <> 'held' then return false; end if;
  if p_expired_only and r.payment_deadline >= now() - interval '5 minutes' then return false; end if;
  if exists (select 1 from public.payments where reservation_id = r.id
      and (status <> 'pending' or type <> 'deposit' or pg_provider <> 'toss' or pg_transaction_id is not null)) then return false; end if;
  delete from public.payments where reservation_id = r.id;
  delete from public.reservations where id = r.id;
  update public.reservation_slots set status = 'open' where id = v_slot;
  delete from public.consultations c where c.id = r.consultation_id
    and not exists (select 1 from public.reservations where consultation_id = c.id);
  return true;
end;
$$;

-- Both the app and the existing pg_cron job now use exactly the same rule.
create or replace function public.expire_stale_pending_reservations()
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; expired integer := 0;
begin
  for r in select id from public.reservations where status = 'pending_payment'
      and payment_confirmation_started_at is null and payment_deadline < now() - interval '5 minutes'
      order by payment_deadline, id limit 100
  loop
    -- Isolate unrelated FK/integrity failures, so one bad order cannot stop all cleanup.
    begin
      if public.cancel_unstarted_toss_reservation(r.id, true) then expired := expired + 1; end if;
    exception when foreign_key_violation or check_violation then
      raise warning 'Unstarted reservation cleanup skipped (integrity constraint)';
    end;
  end loop;
  return expired;
end;
$$;

revoke all on function public.guard_toss_confirmation_reservation() from public, anon, authenticated;
revoke all on function public.guard_toss_confirmation_payment() from public, anon, authenticated;
revoke all on function public.guard_toss_confirmation_slot() from public, anon, authenticated;
revoke all on function public.begin_toss_confirmation(uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.finish_toss_confirmation(uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.cancel_unstarted_toss_reservation(uuid, boolean) from public, anon, authenticated;
revoke all on function public.expire_stale_pending_reservations() from public, anon, authenticated;
grant execute on function public.begin_toss_confirmation(uuid, text, integer, text) to service_role;
grant execute on function public.finish_toss_confirmation(uuid, text, integer, text) to service_role;
grant execute on function public.cancel_unstarted_toss_reservation(uuid, boolean) to service_role;
grant execute on function public.expire_stale_pending_reservations() to service_role;

-- Version gate for previews/rolling deployments: never create an order on the old protocol.
create or replace function public.toss_confirmation_version()
returns integer language sql immutable security invoker set search_path = '' as $$ select 1 $$;
revoke all on function public.toss_confirmation_version() from public, anon, authenticated;
grant execute on function public.toss_confirmation_version() to service_role;
