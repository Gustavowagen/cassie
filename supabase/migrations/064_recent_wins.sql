-- Recent wins feed: the lobby strip now shows real wins instead of sample data.
--
-- transactions RLS only lets a user read their own rows, so the casino-wide
-- feed goes through this security-definer RPC. It reads the owner's settings
-- (casinos.settings.specialFeatures.recentWins) itself, so the minimum and the on/off switch
-- are enforced here, not just hidden in the client.
--
-- A "win" is a positive game ledger row: game_type_id set (so daily spins,
-- which use null, and admin grants stay out) and amount > 0. Synchronous games
-- (dice, plinko, roulette, ...) record the net result; multi-step games
-- (blackjack, mines) record the gross payout on the resolving step.

create index if not exists transactions_casino_created_idx
  on public.transactions (casino_id, created_at desc);

create or replace function public.get_recent_wins(p_casino_id uuid, p_limit int default 14)
returns table (
  id uuid,
  username text,
  avatar_url text,
  amount numeric,
  game_type_id text,
  game_name text,
  created_at timestamptz
) language plpgsql stable security definer set search_path = public as $$
declare
  v_cfg jsonb;
  v_min numeric;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not public.is_casino_member(p_casino_id) then return; end if;

  select c.settings -> 'specialFeatures' -> 'recentWins' into v_cfg from public.casinos c where c.id = p_casino_id;

  -- Missing config means the defaults: on, no minimum.
  -- Type-checked so a malformed value degrades to the default instead of
  -- breaking the lobby.
  if jsonb_typeof(v_cfg -> 'enabled') = 'boolean' and (v_cfg ->> 'enabled')::boolean = false then
    return;
  end if;
  v_min := case when jsonb_typeof(v_cfg -> 'minAmount') = 'number'
                then greatest((v_cfg ->> 'minAmount')::numeric, 0) else 0 end;

  return query
  select t.id, p.username, p.avatar_url, t.amount, t.game_type_id,
         coalesce(g.name, t.game_type_id), t.created_at
  from public.transactions t
  join public.profiles p on p.id = t.user_id
  left join public.game_types g on g.id = t.game_type_id
  where t.casino_id = p_casino_id
    and t.game_type_id is not null
    and t.admin_id is null
    and t.amount > 0
    and t.amount >= v_min
  order by t.created_at desc
  limit least(greatest(coalesce(p_limit, 14), 1), 50);
end;
$$;

revoke execute on function public.get_recent_wins(uuid, int) from public, anon;
grant execute on function public.get_recent_wins(uuid, int) to authenticated;
