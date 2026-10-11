-- Tug of War: a multi-step quick game. Up to 9 pulls, each moving a rope
-- marker one step toward Red or Blue; players can stake on either side
-- between pulls at odds locked per stake. The round state (including every
-- pull, drawn at start) lives here so nothing about future pulls ever reaches
-- the client. See supabase/functions/tug-of-war/engine.ts.
insert into public.game_types (id, name, description, min_bet, max_bet) values
  ('tug_of_war', 'Tug of War', 'Back Red or Blue as the rope swings — odds move with every pull', 1, 100000);

create table public.tug_rounds (
  id uuid primary key default gen_random_uuid(),
  casino_id uuid not null references public.casinos(id) on delete cascade,
  casino_game_id uuid not null references public.casino_games(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  state jsonb not null,
  status text not null default 'active',
  -- Bumped on every write; updates are conditional on it so two requests for
  -- the same round (a double-clicked stake, a stake racing a pull) can't
  -- both apply on top of the same stale state.
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- At most one active round per user per casino. Stakes already paid into an
-- unfinished round are resumed rather than discarded, so a second round is
-- refused instead of replacing the first.
create unique index tug_rounds_one_active_idx
  on public.tug_rounds (casino_id, user_id)
  where status <> 'complete';

-- RLS on with NO policies: only the edge function's service role touches it.
alter table public.tug_rounds enable row level security;

-- Make the game available in every existing casino, as one instance at the
-- game type's default limits. Owners can rename, re-limit or delete it.
insert into public.casino_games (casino_id, game_type_id, custom_name, is_active, min_bet, max_bet, settings)
select c.id, 'tug_of_war', 'Tug of War', true, 1, 100000, '{}'::jsonb
from public.casinos c
where not exists (
  select 1 from public.casino_games g where g.casino_id = c.id and g.game_type_id = 'tug_of_war'
);
