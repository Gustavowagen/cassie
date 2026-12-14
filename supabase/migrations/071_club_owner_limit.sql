-- Cap the number of clubs one user can own at 5.
--
-- Enforced by a trigger on casinos so it holds for every path that sets
-- owner_id: the client insert (CreateCasino), transfer_casino_ownership, and
-- anything added later. A per-owner advisory lock serialises concurrent
-- inserts/transfers for the same user, so parallel requests can't race past
-- the count.

create or replace function public.enforce_club_owner_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if tg_op = 'UPDATE' and new.owner_id is not distinct from old.owner_id then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('club_owner_limit:' || new.owner_id::text, 0));

  select count(*) into v_count
  from public.casinos
  where owner_id = new.owner_id
    and id <> new.id;

  if v_count >= 5 then
    raise exception 'You can own at most 5 clubs'
      using errcode = 'P0001', hint = 'club_owner_limit';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_club_owner_limit() from public, anon, authenticated;

drop trigger if exists casinos_owner_limit on public.casinos;
create trigger casinos_owner_limit
  before insert or update of owner_id on public.casinos
  for each row execute function public.enforce_club_owner_limit();
