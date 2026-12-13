import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { RecentWin } from "../types";

// transactions RLS only exposes a user's own rows, so there is no realtime
// feed to subscribe to — the strip polls instead.
const POLL_MS = 20_000;

/**
 * Casino-wide recent wins via get_recent_wins (migration 064), which applies
 * the owner's on/off switch and minimum amount itself. `refreshKey` re-fetches
 * straight away, e.g. after the owner changes the settings.
 */
export function useRecentWins(casinoId: string, enabled: boolean, refreshKey: unknown) {
  const [wins, setWins] = useState<RecentWin[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!enabled) {
      setWins([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);

    async function load() {
      const { data, error } = await supabase.rpc("get_recent_wins", { p_casino_id: casinoId, p_limit: 14 });
      if (cancelled) return;
      // Best-effort: on a failed poll keep showing what we had.
      if (!error) {
        setWins(((data ?? []) as RecentWin[]).map((w) => ({ ...w, amount: Number(w.amount) })));
      }
      setLoading(false);
    }

    load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [casinoId, enabled, refreshKey]);

  return { wins, loading };
}
