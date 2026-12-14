-- Client error monitoring: crashes caught by the React ErrorBoundary and
-- uncaught window errors / unhandled promise rejections are reported here, so a
-- game that blows up in a player's browser leaves a trace instead of a silent
-- blank screen.
--
-- The table has RLS on and no policies at all: clients can neither read nor
-- write it directly. The only way in is log_client_error (security definer),
-- which truncates every field and rate-limits, so a looping crash or a hostile
-- client can't flood it. Read it from the dashboard / SQL editor:
--
--   select created_at, source, message, url, user_id
--   from client_errors order by created_at desc limit 50;

create table if not exists public.client_errors (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  source text not null,          -- 'boundary:<name>' | 'window.error' | 'unhandledrejection'
  message text not null,
  stack text,
  component_stack text,
  url text,
  user_agent text,
  release text
);

create index if not exists client_errors_created_at_idx
  on public.client_errors (created_at desc);

alter table public.client_errors enable row level security;

create or replace function public.log_client_error(
  p_source text,
  p_message text,
  p_stack text default null,
  p_component_stack text default null,
  p_url text default null,
  p_user_agent text default null,
  p_release text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_recent int;
begin
  -- Rate limit: 30 reports per signed-in user per 10 minutes; signed-out
  -- visitors share a pool of 100 per 10 minutes. Excess reports are dropped
  -- silently — reporting must never itself become an error.
  if v_user is not null then
    select count(*) into v_recent from client_errors
    where user_id = v_user and created_at > now() - interval '10 minutes';
    if v_recent >= 30 then return; end if;
  else
    select count(*) into v_recent from client_errors
    where user_id is null and created_at > now() - interval '10 minutes';
    if v_recent >= 100 then return; end if;
  end if;

  insert into client_errors (user_id, source, message, stack, component_stack, url, user_agent, release)
  values (
    v_user,
    left(coalesce(nullif(p_source, ''), 'unknown'), 100),
    left(coalesce(nullif(p_message, ''), '(no message)'), 2000),
    left(p_stack, 8000),
    left(p_component_stack, 8000),
    left(p_url, 1000),
    left(p_user_agent, 500),
    left(p_release, 100)
  );
end;
$$;

revoke all on function public.log_client_error(text, text, text, text, text, text, text) from public;
grant execute on function public.log_client_error(text, text, text, text, text, text, text) to anon, authenticated;
