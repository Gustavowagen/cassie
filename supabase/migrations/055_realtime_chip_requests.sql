-- Live updates for the admin "pending chip request" dot on the Trades tab.
-- Realtime only delivers a row change to subscribers who can SELECT it, and
-- chip_requests had no policies (RPC-only), so owners/admins get read access
-- to their casino's requests. The policy covers resolved rows too, not just
-- pending ones: otherwise the pending -> accepted/denied UPDATE is invisible
-- and other admins' dots never clear. Members still go through the RPCs.
create policy "Owners and admins can read their casino's chip requests"
  on public.chip_requests for select
  to authenticated
  using (public.is_casino_owner_or_admin(casino_id));

alter publication supabase_realtime add table public.chip_requests;
