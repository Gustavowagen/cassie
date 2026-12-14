-- Per-user rate limit for the game edge functions.
--
-- Every game function calls hit_rate_limit() right after authenticating. One
-- row per user holds two fixed windows: a 1-second burst window and a
-- 60-second sustained window. The limit is per user across all games, so a
-- script cannot get around it by spreading calls over several functions or
-- clubs.
--
-- The table is not reachable by clients (RLS on, no policies) and the RPC is
-- revoked from anon/authenticated: only the functions' service key calls it,
-- passing the user id it has already verified.

create table if not exists public.edge_rate_limits (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  sec_start   timestamptz not null default now(),
  sec_hits    integer     not null default 0,
  min_start   timestamptz not null default now(),
  min_hits    integer     not null default 0
);

alter table public.edge_rate_limits enable row level security;

-- Returns true when the call is allowed (and counts it), false when the user
-- is over either limit. A refused call is not counted, so a script that keeps
-- hammering is let back in as soon as the window rolls over rather than
-- being locked out forever by its own rejected calls.
create or replace function public.hit_rate_limit(
  p_user_id    uuid,
  p_per_second integer default 10,
  p_per_minute integer default 300
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now  timestamptz := clock_timestamp();
  v_row  edge_rate_limits%rowtype;
begin
  insert into edge_rate_limits (user_id, sec_start, sec_hits, min_start, min_hits)
  values (p_user_id, v_now, 0, v_now, 0)
  on conflict (user_id) do nothing;

  select * into v_row from edge_rate_limits where user_id = p_user_id for update;

  if v_now - v_row.sec_start >= interval '1 second' then
    v_row.sec_start := v_now;
    v_row.sec_hits  := 0;
  end if;
  if v_now - v_row.min_start >= interval '60 seconds' then
    v_row.min_start := v_now;
    v_row.min_hits  := 0;
  end if;

  if v_row.sec_hits >= p_per_second or v_row.min_hits >= p_per_minute then
    -- Persist any window reset, but don't count the refused call.
    update edge_rate_limits
       set sec_start = v_row.sec_start, sec_hits = v_row.sec_hits,
           min_start = v_row.min_start, min_hits = v_row.min_hits
     where user_id = p_user_id;
    return false;
  end if;

  update edge_rate_limits
     set sec_start = v_row.sec_start, sec_hits = v_row.sec_hits + 1,
         min_start = v_row.min_start, min_hits = v_row.min_hits + 1
   where user_id = p_user_id;
  return true;
end;
$$;

revoke all on function public.hit_rate_limit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(uuid, integer, integer) to service_role;
