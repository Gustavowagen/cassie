-- Gates of Olympus caps its per-spin stake at 1,000,000 (MAX_STAKE in
-- supabase/functions/olympus/engine.ts), down from the 10,000,000 every other
-- game allows: a free-spins batch costs 100x the stake. The edge function is
-- the real gate; this brings the stored limits in line so the lobby and the
-- admin settings never show a max bet the game would refuse.

update public.game_types
  set max_bet = 1000000
  where id = 'olympus';

-- A row whose min_bet sat above the new cap would fail the
-- max_bet >= min_bet check, so min_bet is pulled down with it.
update public.casino_games
  set max_bet = 1000000,
      min_bet = least(min_bet, 1000000)
  where game_type_id = 'olympus' and max_bet > 1000000;
