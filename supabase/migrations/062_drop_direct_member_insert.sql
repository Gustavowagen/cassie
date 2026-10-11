-- Memberships are created only by the security-definer functions (join_casino,
-- auto_join_owner, accept_join_request), which bypass RLS. This policy (003)
-- let any signed-in user insert their own row directly, which would skip the
-- private-club check and admin approval.
drop policy "Users can join casinos" on public.casino_members;
