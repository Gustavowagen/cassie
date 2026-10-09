-- Crash is retired. Its ledger rows stay (they're real balance history) but
-- are detached from the game type, as daily-spin rows are, so the game_types
-- row can go.
update public.transactions set game_type_id = null where game_type_id = 'crash';
delete from public.casino_games where game_type_id = 'crash';
delete from public.game_types where id = 'crash';
drop table public.crash_rounds;
