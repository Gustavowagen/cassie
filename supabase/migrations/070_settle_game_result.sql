-- record_game_result(p_casino_id, p_game_type_id, p_net_amount, p_description)
-- was granted to every signed-in user (and anon), and trusted the caller's
-- p_net_amount. Anyone could call it from the browser console and credit
-- themselves any number of chips, recorded as a real game win.
--
-- Replaced by settle_game_result, which takes the user explicitly and is
-- callable only with the service key, i.e. from edge functions after they
-- have decided the outcome themselves. Same locking behaviour as before: the
-- member row is locked, so concurrent calls for one player queue up instead
-- of racing.

create or replace function public.settle_game_result(
  p_casino_id uuid,
  p_user_id uuid,
  p_game_type_id text,
  p_net_amount numeric,
  p_description text default null
) returns numeric
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_new_balance numeric(16,4);
begin
  if p_user_id is null or p_game_type_id is null or p_net_amount is null then
    raise exception 'Missing argument';
  end if;

  update public.casino_members
  set balance = balance + p_net_amount
  where casino_id = p_casino_id and user_id = p_user_id
    and balance + p_net_amount >= 0
  returning balance into v_new_balance;

  if not found then
    if exists (select 1 from public.casino_members where casino_id = p_casino_id and user_id = p_user_id) then
      raise exception 'Insufficient balance';
    end if;
    raise exception 'Not a member of this casino';
  end if;

  insert into public.transactions (casino_id, user_id, amount, balance_after, game_type_id, description)
  values (p_casino_id, p_user_id, p_net_amount, v_new_balance, p_game_type_id, p_description);

  return v_new_balance;
end;
$$;

revoke execute on function public.settle_game_result(uuid, uuid, text, numeric, text) from public, anon, authenticated;
grant execute on function public.settle_game_result(uuid, uuid, text, numeric, text) to service_role;

-- Applied only after plinko and tug-of-war were redeployed to call
-- settle_game_result instead.
drop function public.record_game_result(uuid, text, numeric, text);
