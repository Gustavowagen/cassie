-- Atomic balance settlement for every game edge function.
--
-- Before this, most games read the balance, worked out the new one in
-- TypeScript and wrote that number back. Two overlapping requests then
-- overwrote each other: 20 parallel dice bets each saw the same starting
-- balance and the last write won, so most losses vanished; two parallel Mines
-- / Blackjack cash-outs both saw the round as active and both paid.
--
-- Every balance change now goes through one of three functions. Each locks the
-- member row (SELECT ... FOR UPDATE), refuses the stake if the balance does
-- not cover it, applies balance - stake + payout and writes the ledger rows in
-- the same transaction. The round functions also change the round row in that
-- transaction, conditional on the version the caller read and on the round
-- still being active — so a second cash-out of the same round finds nothing to
-- update and is refused before any chips move.
--
-- All three are service-role only: the edge functions call them with the user
-- id they have already verified.

alter table public.mines_rounds     add column if not exists version integer not null default 0;
alter table public.blackjack_rounds add column if not exists version integer not null default 0;

-- Ledger shape (kept as it was per game, since Recent wins and the
-- leaderboard read it):
--   p_payout_description is null -> one row, amount = payout - stake,
--                                   written only when p_description is set
--                                   (net, as synchronous games always did).
--   p_payout_description set     -> a stake row (-stake, p_description) when
--                                   stake > 0, then a payout row (gross
--                                   payout, may be 0), as Mines/Blackjack did.
create or replace function public.settle_game(
  p_casino_id          uuid,
  p_user_id            uuid,
  p_game_type_id       text,
  p_stake              numeric,
  p_payout             numeric,
  p_description        text,
  p_payout_description text default null
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance numeric(16,4);
begin
  if p_stake is null or p_payout is null or p_stake < 0 or p_payout < 0 then
    raise exception 'Invalid amount';
  end if;

  select balance into v_balance
    from casino_members
   where casino_id = p_casino_id and user_id = p_user_id
   for update;
  if not found then
    raise exception 'Not a member of this casino';
  end if;

  if p_stake > v_balance then
    raise exception 'Insufficient balance';
  end if;

  if p_payout_description is null then
    v_balance := v_balance - p_stake + p_payout;
    if p_description is not null then
      insert into transactions (casino_id, user_id, amount, balance_after, game_type_id, description)
      values (p_casino_id, p_user_id, p_payout - p_stake, v_balance, p_game_type_id, p_description);
    end if;
  else
    v_balance := v_balance - p_stake;
    if p_stake > 0 then
      insert into transactions (casino_id, user_id, amount, balance_after, game_type_id, description)
      values (p_casino_id, p_user_id, -p_stake, v_balance, p_game_type_id, p_description);
    end if;
    v_balance := v_balance + p_payout;
    insert into transactions (casino_id, user_id, amount, balance_after, game_type_id, description)
    values (p_casino_id, p_user_id, p_payout, v_balance, p_game_type_id, p_payout_description);
  end if;

  update casino_members
     set balance = v_balance
   where casino_id = p_casino_id and user_id = p_user_id;

  return v_balance;
end;
$$;

-- Starts a Mines or Blackjack round: replaces any unfinished round, inserts the
-- new one and takes the stake (plus any immediate payout) in one transaction.
-- Two starts at once collide on the one-active-round index and the loser rolls
-- back whole, stake included.
create or replace function public.start_game_round(
  p_table              text,
  p_casino_id          uuid,
  p_user_id            uuid,
  p_state              jsonb,
  p_status             text,
  p_game_type_id       text,
  p_stake              numeric,
  p_payout             numeric,
  p_description        text,
  p_payout_description text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round_id uuid;
  v_balance  numeric(16,4);
begin
  if p_table not in ('mines_rounds', 'blackjack_rounds') then
    raise exception 'Unknown round table';
  end if;

  -- Money first: refuses a stake the balance can't cover before touching rounds.
  v_balance := settle_game(p_casino_id, p_user_id, p_game_type_id, p_stake, p_payout,
                           p_description, p_payout_description);

  execute format(
    'delete from %I where casino_id = $1 and user_id = $2 and status <> ''complete''', p_table)
    using p_casino_id, p_user_id;

  execute format(
    'insert into %I (casino_id, user_id, state, status) values ($1, $2, $3, $4) returning id', p_table)
    into v_round_id
    using p_casino_id, p_user_id, p_state, p_status;

  return jsonb_build_object('round_id', v_round_id, 'balance', v_balance);
end;
$$;

-- Advances an active round and settles its money in one transaction. The round
-- update only matches if the row is still at p_expected_version and not
-- complete; otherwise it raises 'Round changed' and nothing is written. With
-- no money to move (stake 0, no descriptions) it just returns the balance.
create or replace function public.settle_round_step(
  p_table              text,
  p_round_id           uuid,
  p_user_id            uuid,
  p_expected_version   integer,
  p_state              jsonb,
  p_status             text,
  p_game_type_id       text,
  p_stake              numeric,
  p_payout             numeric,
  p_description        text,
  p_payout_description text default null
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_casino_id uuid;
  v_balance   numeric(16,4);
begin
  if p_table not in ('mines_rounds', 'blackjack_rounds', 'tug_rounds') then
    raise exception 'Unknown round table';
  end if;

  execute format(
    'update %I
        set state = $1, status = $2, version = version + 1, updated_at = now()
      where id = $3 and user_id = $4 and version = $5 and status <> ''complete''
      returning casino_id', p_table)
    into v_casino_id
    using p_state, p_status, p_round_id, p_user_id, p_expected_version;

  if v_casino_id is null then
    raise exception 'Round changed';
  end if;

  if p_stake = 0 and p_payout = 0 and p_description is null and p_payout_description is null then
    select balance into v_balance
      from casino_members
     where casino_id = v_casino_id and user_id = p_user_id;
    if not found then
      raise exception 'Not a member of this casino';
    end if;
    return v_balance;
  end if;

  return settle_game(v_casino_id, p_user_id, p_game_type_id, p_stake, p_payout,
                     p_description, p_payout_description);
end;
$$;

revoke all on function public.settle_game(uuid, uuid, text, numeric, numeric, text, text) from public, anon, authenticated;
revoke all on function public.start_game_round(text, uuid, uuid, jsonb, text, text, numeric, numeric, text, text) from public, anon, authenticated;
revoke all on function public.settle_round_step(text, uuid, uuid, integer, jsonb, text, text, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.settle_game(uuid, uuid, text, numeric, numeric, text, text) to service_role;
grant execute on function public.start_game_round(text, uuid, uuid, jsonb, text, text, numeric, numeric, text, text) to service_role;
grant execute on function public.settle_round_step(text, uuid, uuid, integer, jsonb, text, text, numeric, numeric, text, text) to service_role;
