-- Number of distinct members who played a game in this casino in the past
-- 7 days, for the lobby sidebar. Reads casino_members.last_played_at, which
-- the transactions trigger (migration 019) only bumps for game rows, so a
-- daily spin or chip grant doesn't count as playing.
--
-- Security definer because plain members can't select other members' rows
-- (migration 046); it returns only the count, and only to members.
create or replace function public.weekly_active_players(p_casino_id uuid)
returns integer
language sql
security definer
stable
set search_path = public
as $$
  select case
    when public.is_casino_member(p_casino_id) then (
      select count(*)::integer
      from public.casino_members
      where casino_id = p_casino_id
        and last_played_at >= now() - interval '7 days'
    )
    else 0
  end;
$$;

revoke execute on function public.weekly_active_players(uuid) from public, anon;
grant execute on function public.weekly_active_players(uuid) to authenticated;
