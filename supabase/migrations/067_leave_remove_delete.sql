-- Leaving a club, removing (kicking) a member, and deleting a club.
--
-- Removal is not a ban: the removed user can join an open club again or send
-- a new request to a private one straight away (request_to_join only refuses
-- current members, and the one-pending-request index only counts pending rows).
--
-- Balance carries over a leave/rejoin. Without this, leaving and rejoining an
-- open club would reset a broke player to the starting balance, an endless
-- free refill. The balance at exit is parked in former_members and restored
-- by join_casino / accept_join_request instead of the starting balance.

create table public.former_members (
  casino_id uuid not null references public.casinos(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  balance   numeric(16,4) not null default 0,
  left_at   timestamptz not null default now(),
  removed_by uuid references auth.users(id) on delete set null,
  primary key (casino_id, user_id)
);

-- Internal bookkeeping only: RLS on, no policies, touched only by the
-- security-definer functions below.
alter table public.former_members enable row level security;

-- Shared exit path for leave_casino and remove_member. Callers check
-- permissions; this does the bookkeeping and the delete.
create or replace function public._exit_casino(p_casino_id uuid, p_user_id uuid, p_removed_by uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_member public.casino_members;
begin
  select * into v_member from public.casino_members
  where casino_id = p_casino_id and user_id = p_user_id
  for update;
  if not found then raise exception 'Member not found'; end if;

  insert into public.former_members (casino_id, user_id, balance, left_at, removed_by)
  values (p_casino_id, p_user_id, v_member.balance, now(), p_removed_by)
  on conflict (casino_id, user_id) do update
    set balance = excluded.balance, left_at = excluded.left_at, removed_by = excluded.removed_by;

  -- An agent's downline no longer reports to anyone.
  if v_member.role = 'agent' then
    update public.casino_members set agent_id = null
    where casino_id = p_casino_id and agent_id = p_user_id;
  end if;

  -- Pending chip requests from a non-member can't be acted on.
  delete from public.chip_requests
  where casino_id = p_casino_id and user_id = p_user_id and status = 'pending';

  delete from public.casino_members where id = v_member.id;
end;
$$;

revoke execute on function public._exit_casino(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.leave_casino(p_casino_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  if exists (select 1 from public.casinos where id = p_casino_id and owner_id = auth.uid()) then
    raise exception 'The owner cannot leave. Transfer ownership or delete the club instead';
  end if;

  perform public._exit_casino(p_casino_id, auth.uid(), null);
end;
$$;

-- Owner can remove anyone but themselves. Admins can remove members and
-- agents, but not other admins or the owner.
create or replace function public.remove_member(p_casino_id uuid, p_target_user_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_owner_id uuid;
  v_target_role text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select owner_id into v_owner_id from public.casinos where id = p_casino_id;
  if not found then raise exception 'Casino not found'; end if;

  if not public.is_casino_owner_or_admin(p_casino_id) then
    raise exception 'Only the casino creator or an admin can remove members';
  end if;

  if p_target_user_id = auth.uid() then
    raise exception 'You cannot remove yourself';
  end if;

  if p_target_user_id = v_owner_id then
    raise exception 'The owner cannot be removed';
  end if;

  select role into v_target_role from public.casino_members
  where casino_id = p_casino_id and user_id = p_target_user_id;
  if not found then raise exception 'Member not found'; end if;

  if v_target_role = 'admin' and auth.uid() <> v_owner_id then
    raise exception 'Only the casino creator can remove an admin';
  end if;

  perform public._exit_casino(p_casino_id, p_target_user_id, auth.uid());
end;
$$;

-- Owner only. The name must be typed back as a confirmation; every child
-- table cascades from casinos.
create or replace function public.delete_casino(p_casino_id uuid, p_confirm_name text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_casino public.casinos;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select * into v_casino from public.casinos where id = p_casino_id for update;
  if not found then raise exception 'Casino not found'; end if;

  if v_casino.owner_id <> auth.uid() then
    raise exception 'Only the casino creator can delete the club';
  end if;

  if btrim(coalesce(p_confirm_name, '')) <> btrim(v_casino.name) then
    raise exception 'The name you typed does not match the club name';
  end if;

  delete from public.casinos where id = p_casino_id;
end;
$$;

revoke execute on function public.leave_casino(uuid) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
revoke execute on function public.delete_casino(uuid, text) from public, anon;
grant execute on function public.leave_casino(uuid) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.delete_casino(uuid, text) to authenticated;

-- Rejoining restores the balance held at exit instead of the starting balance.
create or replace function public.join_casino(p_casino_id uuid)
returns casino_members
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_starting_balance numeric(16,4);
  v_is_private boolean;
  v_member public.casino_members;
  v_former numeric(16,4);
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select (settings->>'startingBalance')::numeric(16,4), is_private
  into v_starting_balance, v_is_private
  from public.casinos
  where id = p_casino_id and is_active = true;

  if not found then
    raise exception 'Casino not found or inactive';
  end if;

  if v_is_private then
    raise exception 'This club is private';
  end if;

  delete from public.former_members
  where casino_id = p_casino_id and user_id = auth.uid()
  returning balance into v_former;

  insert into public.casino_members (casino_id, user_id, balance)
  values (p_casino_id, auth.uid(), coalesce(v_former, v_starting_balance))
  returning * into v_member;

  update public.join_requests
  set status = 'accepted', resolved_at = now(), resolved_by = null
  where casino_id = p_casino_id and user_id = auth.uid() and status = 'pending';

  return v_member;
end;
$$;

create or replace function public.accept_join_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_req public.join_requests;
  v_former numeric(16,4);
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select * into v_req from public.join_requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'Request already resolved'; end if;

  if not public.is_casino_owner_or_admin(v_req.casino_id) then
    raise exception 'Only the casino creator or an admin can resolve join requests';
  end if;

  delete from public.former_members
  where casino_id = v_req.casino_id and user_id = v_req.user_id
  returning balance into v_former;

  insert into public.casino_members (casino_id, user_id, balance)
  select v_req.casino_id, v_req.user_id,
         coalesce(v_former, (settings->>'startingBalance')::numeric(16,4), 0)
  from public.casinos where id = v_req.casino_id
  on conflict (casino_id, user_id) do nothing;

  update public.join_requests
  set status = 'accepted', resolved_by = auth.uid(), resolved_at = now()
  where id = p_request_id;

  insert into public.notifications (casino_id, user_id, type, payload)
  values (v_req.casino_id, v_req.user_id, 'join_request_accepted',
          jsonb_build_object('request_id', p_request_id));
end;
$$;
