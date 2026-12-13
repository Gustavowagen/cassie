-- Recent wins becomes "biggest recent wins": of the wins in the last month,
-- each player appears once (their biggest win), and the strip is ordered by
-- amount, largest first. So an ordinary blackjack hand no longer takes the
-- first spot just because it happened most recently.
--
-- Same win definition, settings and access rules as 064.

create or replace function public.get_recent_wins(p_casino_id uuid, p_limit int default 14)
returns table (
  id uuid, username text, avatar_url text, amount numeric,
  game_type_id text, game_name text, created_at timestamptz
) language plpgsql stable security definer set search_path = public as $$
declare
  v_cfg jsonb;
  v_min numeric;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not public.is_casino_member(p_casino_id) then return; end if;

  select c.settings -> 'specialFeatures' -> 'recentWins' into v_cfg from public.casinos c where c.id = p_casino_id;

  if jsonb_typeof(v_cfg -> 'enabled') = 'boolean' and (v_cfg ->> 'enabled')::boolean = false then
    return;
  end if;
  v_min := case when jsonb_typeof(v_cfg -> 'minAmount') = 'number'
                then greatest((v_cfg ->> 'minAmount')::numeric, 0) else 0 end;

  return query
  select b.id, p.username, p.avatar_url, b.amount, b.game_type_id,
         coalesce(g.name, b.game_type_id), b.created_at
  from (
    -- One row per player: their biggest win (newest breaks a tie).
    select distinct on (t.user_id) t.id, t.user_id, t.amount, t.game_type_id, t.created_at
    from public.transactions t
    where t.casino_id = p_casino_id
      and t.created_at > now() - interval '1 month'
      and t.game_type_id is not null
      and t.admin_id is null
      and t.amount > 0
      and t.amount >= v_min
    order by t.user_id, t.amount desc, t.created_at desc
  ) b
  join public.profiles p on p.id = b.user_id
  left join public.game_types g on g.id = b.game_type_id
  order by b.amount desc, b.created_at desc
  limit least(greatest(coalesce(p_limit, 14), 1), 50);
end;
$$;
