-- Hardening for 060: pin search_path on every function it defines, lock the
-- new RPCs to signed-in users (same shape as 057), compare the club code on
-- the input side only, and give accept_join_request a 0 fallback when a club
-- has no startingBalance (as auto_join_owner does).
--
-- join_casino keeps the grants it already had; only its search_path is set.
alter function public.join_casino(uuid) set search_path = public;
alter function public.set_casino_privacy(uuid, boolean) set search_path = public;
alter function public.cancel_join_request(uuid) set search_path = public;
alter function public.deny_join_request(uuid) set search_path = public;
alter function public.list_join_requests(uuid) set search_path = public;
alter function public.get_my_join_request(uuid) set search_path = public;

create or replace function public.request_to_join(p_casino_id uuid, p_code text)
returns public.join_requests
language plpgsql security definer
set search_path = public as $$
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

  if upper(btrim(coalesce(p_code, ''))) <> v_casino.join_code then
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

create or replace function public.accept_join_request(p_request_id uuid)
returns void language plpgsql security definer
set search_path = public as $$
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
  select v_req.casino_id, v_req.user_id, coalesce((settings->>'startingBalance')::numeric(16,4), 0)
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

revoke execute on function public.set_casino_privacy(uuid, boolean) from public, anon;
revoke execute on function public.request_to_join(uuid, text) from public, anon;
revoke execute on function public.cancel_join_request(uuid) from public, anon;
revoke execute on function public.accept_join_request(uuid) from public, anon;
revoke execute on function public.deny_join_request(uuid) from public, anon;
revoke execute on function public.list_join_requests(uuid) from public, anon;
revoke execute on function public.get_my_join_request(uuid) from public, anon;

grant execute on function public.set_casino_privacy(uuid, boolean) to authenticated;
grant execute on function public.request_to_join(uuid, text) to authenticated;
grant execute on function public.cancel_join_request(uuid) to authenticated;
grant execute on function public.accept_join_request(uuid) to authenticated;
grant execute on function public.deny_join_request(uuid) to authenticated;
grant execute on function public.list_join_requests(uuid) to authenticated;
grant execute on function public.get_my_join_request(uuid) to authenticated;
