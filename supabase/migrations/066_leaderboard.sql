-- Leaderboard: the lobby's Leaderboard card now opens a real ranking, configured
-- by the owner under Settings -> Special Features
-- (casinos.settings.specialFeatures.leaderboard).
--
-- transactions RLS only lets a user read their own rows, so the casino-wide
-- ranking goes through this security-definer RPC. Like get_recent_wins it reads
-- the settings itself, so the on/off switch, metric, period, size and staff
-- exclusion hold server-side, not just in the client. Every setting is
-- type-checked and falls back to its default, so a malformed value never
-- breaks the lobby.
--
-- Metrics, over game ledger rows (game_type_id set, no admin_id) in the period:
--   net_profit  - sum of amounts. Synchronous games record the net result and
--                 multi-step games record bet and payout separately, so the
--                 sum is the true profit either way.
--   biggest_win - largest single positive row.
--   win_count   - number of positive rows.
--   balance     - current chip balance (period does not apply).
--
-- Returns the top `size` players, plus the caller's own row when they are
-- outside it and showMyRank is on. Ties share a rank.

create or replace function public.get_leaderboard(p_casino_id uuid)
returns table (
  rank bigint,
  username text,
  avatar_url text,
  value numeric,
  is_me boolean
) language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_cfg jsonb;
  v_owner uuid;
  v_metric text;
  v_period text;
  v_size int;
  v_excl boolean;
  v_mine boolean;
  v_since timestamptz;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not public.is_casino_member(p_casino_id) then return; end if;

  select c.settings -> 'specialFeatures' -> 'leaderboard', c.owner_id
    into v_cfg, v_owner
    from public.casinos c where c.id = p_casino_id;

  if jsonb_typeof(v_cfg -> 'enabled') = 'boolean' and (v_cfg ->> 'enabled')::boolean = false then
    return;
  end if;

  v_metric := case when v_cfg ->> 'metric' in ('net_profit', 'biggest_win', 'win_count', 'balance')
                   then v_cfg ->> 'metric' else 'net_profit' end;
  v_period := case when v_cfg ->> 'period' in ('day', 'week', 'month', 'all')
                   then v_cfg ->> 'period' else 'week' end;
  v_size := case when jsonb_typeof(v_cfg -> 'size') = 'number'
                 then least(greatest(round((v_cfg ->> 'size')::numeric)::int, 3), 50) else 10 end;
  v_excl := case when jsonb_typeof(v_cfg -> 'excludeStaff') = 'boolean'
                 then (v_cfg ->> 'excludeStaff')::boolean else true end;
  v_mine := case when jsonb_typeof(v_cfg -> 'showMyRank') = 'boolean'
                 then (v_cfg ->> 'showMyRank')::boolean else true end;
  v_since := case v_period
               when 'day' then now() - interval '1 day'
               when 'week' then now() - interval '7 days'
               when 'month' then now() - interval '30 days'
               else '-infinity'::timestamptz end;

  return query
  with eligible as (
    select m.user_id, m.balance
    from public.casino_members m
    where m.casino_id = p_casino_id
      and (not v_excl or (m.role not in ('admin', 'agent') and m.user_id <> v_owner))
  ),
  scores as (
    select e.user_id, e.balance::numeric as score
    from eligible e
    where v_metric = 'balance'
    union all
    select t.user_id,
           case v_metric
             when 'net_profit' then sum(t.amount)
             when 'biggest_win' then max(t.amount) filter (where t.amount > 0)
             else (count(*) filter (where t.amount > 0))::numeric
           end
    from public.transactions t
    join eligible e on e.user_id = t.user_id
    where v_metric <> 'balance'
      and t.casino_id = p_casino_id
      and t.game_type_id is not null
      and t.admin_id is null
      and t.created_at > v_since
    group by t.user_id
  ),
  ranked as (
    select s.user_id, s.score, p.username, p.avatar_url,
           rank() over (order by s.score desc) as rk,
           row_number() over (order by s.score desc, p.username) as rn
    from scores s
    join public.profiles p on p.id = s.user_id
    -- Biggest win / win count only list players who actually won something.
    where s.score is not null and (v_metric in ('net_profit', 'balance') or s.score > 0)
  )
  select r.rk, r.username, r.avatar_url, r.score, r.user_id = auth.uid()
  from ranked r
  where r.rn <= v_size or (v_mine and r.user_id = auth.uid())
  order by r.rn;
end;
$$;

revoke execute on function public.get_leaderboard(uuid) from public, anon;
grant execute on function public.get_leaderboard(uuid) to authenticated;
