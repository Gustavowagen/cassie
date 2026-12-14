-- record_game_result applied any net amount the caller passed, and was
-- executable by anon/authenticated — so anyone could call it from the browser
-- with a positive p_net_amount and mint chips. Since migration 070 no edge
-- function uses it (Plinko and Tug of War call the service-only settle_game /
-- settle_round_step instead), so it is revoked from clients outright. Kept, not
-- dropped, so an old cached edge function fails loudly rather than oddly.
revoke all on function public.record_game_result(uuid, text, numeric, text) from public, anon, authenticated;
