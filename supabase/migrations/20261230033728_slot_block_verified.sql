alter table public.slot_block_sms add column verified_at timestamptz, add column verified_session uuid;
grant update (verified_at, verified_session) on public.slot_block_sms to service_role;

-- A replacement account or destination must verify again.
create function public.reset_slot_verification() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.verified_at := null;
  new.verified_session := null;
  new.code_mac := null;
  new.challenge := null;
  new.revision := gen_random_uuid();
  return new;
end;
$$;
revoke execute on function public.reset_slot_verification() from public, anon, authenticated;
create trigger reset_slot_verification before update of owner_id, phone on public.slot_block_sms
for each row when (old.owner_id is distinct from new.owner_id or old.phone is distinct from new.phone)
execute function public.reset_slot_verification();
