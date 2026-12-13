import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { LeaderboardRow } from "../types";

/**
 * Casino-wide ranking via get_leaderboard (migration 066), which applies all
 * of the owner's settings itself. Fetched only while `active` (the modal is
 * open), and again each time it opens.
 */
export function useLeaderboard(casinoId: string, active: boolean) {
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    supabase.rpc("get_leaderboard", { p_casino_id: casinoId }).then(({ data, error }) => {
      if (cancelled) return;
      if (error) setError("Couldn’t load the leaderboard.");
      else
        setRows(
          ((data ?? []) as LeaderboardRow[]).map((r) => ({ ...r, rank: Number(r.rank), value: Number(r.value) }))
        );
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [casinoId, active]);

  return { rows, loading, error };
}
