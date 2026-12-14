-- Players could write their own ledger rows.
--
-- The insert policy from 005 let any signed-in user add a transactions row for
-- themselves with any amount, game and club. Balances were untouched, but those
-- rows feed Biggest wins (get_recent_wins), the leaderboard (get_leaderboard)
-- and club stats, so anyone could put themselves at #1.
--
-- Nothing legitimate needs it: the edge functions write with the service key and
-- every SQL writer (settle_game_result, claim_daily_spin, give_chips,
-- remove_chips, accept_chip_request) is SECURITY DEFINER, all of which bypass
-- RLS. With no insert policy left, client inserts are refused.

drop policy if exists "System can insert transactions" on public.transactions;
drop policy if exists "Users can insert own transactions" on public.transactions;

-- Second layer: clients never write the ledger, so take the write grants away
-- too. A future permissive policy then still cannot reopen the hole. Reads keep
-- going through the "Users can view own transactions" policy.
revoke insert, update, delete, truncate on public.transactions from anon, authenticated;
