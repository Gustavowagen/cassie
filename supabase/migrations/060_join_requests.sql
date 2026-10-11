-- Private clubs: a private club can only be joined by typing its code and
-- sending a request, which the owner or an admin accepts or denies.
-- Existing clubs stay open (is_private defaults to false).
alter table public.casinos add column is_private boolean not null default false;

create table public.join_requests (
  id uuid primary key default gen_random_uuid(),
  casino_id uuid not null references public.casinos(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','denied','cancelled')),
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index join_requests_one_pending_per_user
  on public.join_requests (casino_id, user_id)
  where status = 'pending';

alter table public.join_requests enable row level security;
-- Writes and the requester's own reads go through the security definer RPCs
-- below. Owners and admins get a select policy so realtime can deliver changes
-- (same shape as migration 055); resolved rows are included so the pending
-- badge clears when another admin resolves a request.
create policy "Owners and admins can read their casino's join requests"
  on public.join_requests for select
  to authenticated
  using (public.is_casino_owner_or_admin(casino_id));

alter publication supabase_realtime add table public.join_requests;

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'chip_request_created', 'chip_request_accepted', 'chip_request_denied',
    'join_request_created', 'join_request_accepted', 'join_request_denied'
  ));

create or replace function public.set_casino_privacy(p_casino_id uuid, p_is_private boolean)
returns void language plpgsql security definer as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  if not public.is_casino_owner_or_admin(p_casino_id) then
    raise exception 'Only the casino creator or an admin can change this setting';
  end if;

  update public.casinos set is_private = p_is_private where id = p_casino_id;
end;
$$;

create or replace function public.join_casino(p_casino_id uuid)
returns public.casino_members
language plpgsql security definer as $$
declare
  v_starting_balance numeric(16,4);
  v_is_private boolean;
  v_member public.casino_members;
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

  insert into public.casino_members (casino_id, user_id, balance)
  values (p_casino_id, auth.uid(), v_starting_balance)
  returning * into v_member;

  -- Joining directly settles any request the caller still had open.
  update public.join_requests
  set status = 'accepted', resolved_at = now(), resolved_by = null
  where casino_id = p_casino_id and user_id = auth.uid() and status = 'pending';

  return v_member;
end;
$$;

create or replace function public.request_to_join(p_casino_id uuid, p_code text)
returns public.join_requests
language plpgsql security definer as $$
declare
  v_casino public.casinos;
  v_request public.join_requests;
  v_username text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select * into v_casino from public.casinos where id = p_casino_id and is_active = true;
  if not found then
    raise exception 'Casino not found or inactive';
  end if;

  if not v_casino.is_private then
    raise exception 'This club is open — join directly';
  end if;

  if exists (
    select 1 from public.casino_members
    where casino_id = p_casino_id and user_id = auth.uid()
  ) then
    raise exception 'You are already a member';
  end if;

  if upper(btrim(coalesce(p_code, ''))) <> upper(btrim(coalesce(v_casino.join_code, ''))) then
    raise exception 'Wrong club code';
  end if;

  insert into public.join_requests (casino_id, user_id)
  values (p_casino_id, auth.uid())
  returning * into v_request;

  select username into v_username from public.profiles where id = auth.uid();

  insert into public.notifications (casino_id, user_id, type, payload)
  select p_casino_id, recipient, 'join_request_created',
         jsonb_build_object('request_id', v_request.id, 'requester_username', v_username)
  from (
    select user_id as recipient from public.casino_members
    where casino_id = p_casino_id and role = 'admin' and user_id <> auth.uid()
    union
    select owner_id from public.casinos
    where id = p_casino_id and owner_id <> auth.uid()
  ) recipients;

  return v_request;
end;
$$;

create or replace function public.cancel_join_request(p_request_id uuid)
returns void language plpgsql security definer as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  update public.join_requests
  set status = 'cancelled', resolved_at = now()
  where id = p_request_id and user_id = auth.uid() and status = 'pending';

  if not found then
    raise exception 'No pending request to cancel';
  end if;
end;
$$;

create or replace function public.accept_join_request(p_request_id uuid)
returns void language plpgsql security definer as $$
declare
  v_req public.join_requests;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select * into v_req from public.join_requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'Request already resolved'; end if;

  if not public.is_casino_owner_or_admin(v_req.casino_id) then
    raise exception 'Only the casino creator or an admin can resolve join requests';
  end if;

  insert into public.casino_members (casino_id, user_id, balance)
  select v_req.casino_id, v_req.user_id, (settings->>'startingBalance')::numeric(16,4)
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

create or replace function public.deny_join_request(p_request_id uuid)
returns void language plpgsql security definer as $$
declare
  v_req public.join_requests;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select * into v_req from public.join_requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'Request already resolved'; end if;

  if not public.is_casino_owner_or_admin(v_req.casino_id) then
    raise exception 'Only the casino creator or an admin can resolve join requests';
  end if;

  update public.join_requests
  set status = 'denied', resolved_by = auth.uid(), resolved_at = now()
  where id = p_request_id;

  insert into public.notifications (casino_id, user_id, type, payload)
  values (v_req.casino_id, v_req.user_id, 'join_request_denied',
          jsonb_build_object('request_id', p_request_id));
end;
$$;

create or replace function public.list_join_requests(p_casino_id uuid)
returns table (
  id uuid,
  user_id uuid,
  username text,
  created_at timestamptz
) language plpgsql security definer as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  return query
  select r.id, r.user_id, p.username, r.created_at
  from public.join_requests r
  join public.profiles p on p.id = r.user_id
  where r.casino_id = p_casino_id
    and r.status = 'pending'
    and public.is_casino_owner_or_admin(p_casino_id)
  order by r.created_at asc;
end;
$$;

create or replace function public.get_my_join_request(p_casino_id uuid)
returns table (
  id uuid,
  status text,
  created_at timestamptz
) language plpgsql security definer as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  return query
  select r.id, r.status, r.created_at
  from public.join_requests r
  where r.casino_id = p_casino_id and r.user_id = auth.uid()
  order by r.created_at desc
  limit 1;
end;
$$;
