import { useState, useCallback } from "react";
import { supabase } from "../lib/supabase";
import type { Side, TugState } from "../lib/tugOfWar";

const FALLBACK: Record<string, string> = {
  resume: "Couldn't load your round, please reopen the game",
  start: "Failed to place stake, please try again",
  stake: "Failed to place stake, please try again",
  pull: "Failed to pull, please try again",
};

export function useTugOfWar(casinoId: string | undefined, gameId: string | undefined) {
  const [state, setState] = useState<TugState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Returns the parsed response; a non-2xx throws with the function's own
  // { error } message (which lives on error.context, not on `data`).
  const invoke = useCallback(async <T,>(body: Record<string, unknown>): Promise<T> => {
    setLoading(true);
    setError(null);
    const { data, error } = await supabase.functions.invoke("tug-of-war", { body });
    setLoading(false);
    if (error) {
      let message = FALLBACK[body.action as string] ?? "Something went wrong";
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") {
        try {
          const parsed = await ctx.json();
          if (parsed?.error) message = parsed.error as string;
        } catch {
          /* keep the fallback message */
        }
      }
      setError(message);
      throw new Error(message);
    }
    return data as T;
  }, []);

  /** Picks up an unfinished round, if the player left one. Resolves to the current balance. */
  const resume = useCallback(async () => {
    const res = await invoke<{ round: TugState | null; balance: number }>({ action: "resume", casino_id: casinoId });
    setState(res.round);
    return res;
  }, [invoke, casinoId]);

  const start = useCallback(
    async (side: Side, bet: number) => {
      const res = await invoke<TugState>({ action: "start", casino_id: casinoId, casino_game_id: gameId, side, bet });
      setState(res);
      return res;
    },
    [invoke, casinoId, gameId],
  );

  const stake = useCallback(
    async (side: Side, bet: number) => {
      if (!state) throw new Error("No active round");
      const res = await invoke<TugState>({ action: "stake", round_id: state.roundId, side, bet });
      setState(res);
      return res;
    },
    [invoke, state],
  );

  const pull = useCallback(async () => {
    if (!state) throw new Error("No active round");
    const res = await invoke<TugState>({ action: "pull", round_id: state.roundId });
    setState(res);
    return res;
  }, [invoke, state]);

  const reset = useCallback(() => setState(null), []);

  return { state, loading, error, resume, start, stake, pull, reset };
}
