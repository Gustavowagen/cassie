// Per-user rate limit shared by every game edge function.
//
// Backed by the hit_rate_limit RPC (migration 069), which only the service
// key may call. The limit is per user across all games: 10 calls a second
// and 300 a minute — well above what a person clicking can reach, even
// revealing Mines tiles quickly, but it stops a script from firing thousands
// of bets and padding the leaderboard.
//
// Fails open: if the limiter itself errors, the bet goes through. Play money
// isn't worth taking every game down over a limiter hiccup.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export const RATE_LIMIT_MESSAGE = "You're playing too fast. Wait a moment and try again.";

/** Returns true when the call may proceed. */
export async function allowRequest(admin: SupabaseClient, userId: string): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc("hit_rate_limit", { p_user_id: userId });
    if (error) {
      console.error("rate limit check failed", error);
      return true;
    }
    return data !== false;
  } catch (e) {
    console.error("rate limit check threw", e);
    return true;
  }
}
