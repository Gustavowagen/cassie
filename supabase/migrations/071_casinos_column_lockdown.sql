-- Lock down direct client writes to sensitive casinos columns.
--
-- The "Owner or admin can update casino" policy (migration 020) is row-level
-- only, so any admin could PATCH every column — including owner_id (take over
-- the club, then delete it or demote the real owner), member_count, join_code
-- and is_private. RLS can't restrict columns, so do it with column privileges.
--
-- Clients may only write the columns the settings screens actually save:
--   update: description, theme, settings, rules
--   insert: name, slug, description, owner_id, settings, theme, rules
-- Everything else goes through SECURITY DEFINER RPCs/triggers, which run as the
-- table owner and are unaffected: set_casino_privacy (is_private),
-- transfer_casino_ownership (owner_id), casinos_member_count_sync
-- (member_count), delete_casino (delete). join_code / slug / id / created_at /
-- is_active keep their insert-time defaults.

revoke insert, update, delete, truncate, trigger, references
  on public.casinos from anon, authenticated;

grant insert (name, slug, description, owner_id, settings, theme, rules)
  on public.casinos to authenticated;

grant update (description, theme, settings, rules)
  on public.casinos to authenticated;

-- Row check on update as well as the USING filter, so a row can never be
-- written into a state the writer couldn't have selected for update.
drop policy if exists "Owner or admin can update casino" on public.casinos;
create policy "Owner or admin can update casino"
  on public.casinos for update
  using (auth.uid() = owner_id or public.is_casino_admin(id))
  with check (auth.uid() = owner_id or public.is_casino_admin(id));

-- Deleting a club goes through delete_casino (migration 067), which makes the
-- owner type the club name. No direct deletes.
drop policy if exists "Only owner can delete casino" on public.casinos;
