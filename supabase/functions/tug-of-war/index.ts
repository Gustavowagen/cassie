import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { allowRequest, RATE_LIMIT_MESSAGE } from "../_shared/rateLimit.ts";
import { startRound, addStake, pull, sanitize, roundMoney, type RoundState, type Side } from "./engine.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const GAME = "tug_of_war";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

const rng = () => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 2 ** 32;
};

const sideName = (s: Side) => (s === "red" ? "Red" : "Blue");

interface RoundRow {
  id: string;
  casino_id: string;
  casino_game_id: string;
  state: RoundState;
  status: string;
  version: number;
}

// Every balance change goes through settle_game_result (service key only,
// migration 070), which locks the member row, so concurrent stakes can't race
// a stale read-then-write.
async function applyNet(
  admin: SupabaseClient,
  userId: string,
  casinoId: string,
  net: number,
  description: string,
): Promise<{ balance?: number; error?: Response }> {
  const { data, error } = await admin.rpc("settle_game_result", {
    p_casino_id: casinoId,
    p_user_id: userId,
    p_game_type_id: GAME,
    p_net_amount: net,
    p_description: description,
  });
  if (error) {
    const status = /insufficient/i.test(error.message) ? 400 : /member/i.test(error.message) ? 403 : 500;
    return { error: json({ error: /insufficient/i.test(error.message) ? "Insufficient balance" : error.message }, status) };
  }
  return { balance: Number(data) };
}

async function betLimits(admin: SupabaseClient, casinoGameId: string, casinoId: string) {
  const { data } = await admin
    .from("casino_games")
    .select("min_bet, max_bet")
    .eq("id", casinoGameId)
    .eq("casino_id", casinoId)
    .eq("game_type_id", GAME)
    .single();
  return data as { min_bet: number; max_bet: number } | null;
}

function checkStake(amount: unknown, cg: { min_bet: number; max_bet: number }): number | Response {
  if (typeof amount !== "number" || !isFinite(amount) || amount <= 0) return json({ error: "Invalid stake" }, 400);
  const valid = roundMoney(amount);
  if (valid < Number(cg.min_bet) || valid > Number(cg.max_bet)) {
    return json({ error: `Stake must be between ${cg.min_bet} and ${cg.max_bet}` }, 400);
  }
  return valid;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(SUPABASE_URL, SERVICE_KEY);

    const { data: auth } = await userClient.auth.getUser();
    const user = auth.user;
    if (!user) return json({ error: "Not authenticated" }, 401);
    if (!(await allowRequest(admin, user.id))) return json({ error: RATE_LIMIT_MESSAGE }, 429);

    const body = await req.json();

    async function currentBalance(casinoId: string): Promise<number> {
      const { data } = await userClient
        .from("casino_members")
        .select("balance")
        .eq("casino_id", casinoId)
        .eq("user_id", user!.id)
        .single();
      return Number(data?.balance ?? 0);
    }

    async function loadRound(roundId: string): Promise<RoundRow | null> {
      const { data } = await admin
        .from("tug_rounds")
        .select("id, casino_id, casino_game_id, state, status, version")
        .eq("id", roundId)
        .eq("user_id", user!.id)
        .single();
      return data as RoundRow | null;
    }

    // Conditional on the version read, so a concurrent write makes this a no-op.
    async function saveRound(row: RoundRow, next: RoundState): Promise<boolean> {
      const { data } = await admin
        .from("tug_rounds")
        .update({ state: next, status: next.status, version: row.version + 1, updated_at: new Date().toISOString() })
        .eq("id", row.id)
        .eq("version", row.version)
        .select("id");
      return (data?.length ?? 0) === 1;
    }

    // The player's unfinished round in this casino, if any — stakes already
    // paid into it are never thrown away, so the client resumes it on open.
    // Any Tug of War instance resumes it (only one can be active per casino);
    // further stakes stay bound by the limits of the instance it started in.
    if (body.action === "resume") {
      const { casino_id } = body as { casino_id: string };
      const { data: row } = await admin
        .from("tug_rounds")
        .select("id, casino_id, casino_game_id, state, status, version")
        .eq("casino_id", casino_id)
        .eq("user_id", user.id)
        .neq("status", "complete")
        .maybeSingle();
      const balance = await currentBalance(casino_id);
      if (!row) return json({ round: null, balance });
      return json({ round: sanitize(row.state as RoundState, row.id, balance), balance });
    }

    if (body.action === "start") {
      const { casino_id, casino_game_id, side, bet } = body as {
        casino_id: string;
        casino_game_id: string;
        side: Side;
        bet: number;
      };
      if (side !== "red" && side !== "blue") return json({ error: "Pick Red or Blue" }, 400);
      const cg = await betLimits(admin, casino_game_id, casino_id);
      if (!cg) return json({ error: "Game not found" }, 400);
      const amount = checkStake(bet, cg);
      if (amount instanceof Response) return amount;

      const state = startRound({ side, amount, rng });

      // Insert first: the one-active-round index turns a double start into a
      // failed insert here, before any chips move.
      const { data: round, error: insertError } = await admin
        .from("tug_rounds")
        .insert({ casino_id, casino_game_id, user_id: user.id, state, status: state.status })
        .select("id")
        .single();
      if (insertError || !round) {
        return json({ error: "You already have a round in progress — reopen the game to continue it" }, 409);
      }

      const stake = state.stakes[0];
      const res = await applyNet(
        admin,
        user.id,
        casino_id,
        -amount,
        `Tug of War: ${amount} on ${sideName(side)} at ${stake.multiplier}x`,
      );
      if (res.error) {
        await admin.from("tug_rounds").delete().eq("id", round.id);
        return res.error;
      }
      return json(sanitize(state, round.id, res.balance!));
    }

    if (body.action === "stake") {
      const { round_id, side, bet } = body as { round_id: string; side: Side; bet: number };
      const row = await loadRound(round_id);
      if (!row) return json({ error: "Round not found" }, 404);
      if (row.status === "complete") return json({ error: "Round already finished" }, 400);
      const cg = await betLimits(admin, row.casino_game_id, row.casino_id);
      if (!cg) return json({ error: "Game not found" }, 400);
      const amount = checkStake(bet, cg);
      if (amount instanceof Response) return amount;

      let next: RoundState;
      try {
        next = addStake(row.state, side, amount);
      } catch (e) {
        return json({ error: (e as Error).message }, 400);
      }
      const stake = next.stakes[next.stakes.length - 1];

      const res = await applyNet(
        admin,
        user.id,
        row.casino_id,
        -amount,
        `Tug of War: ${amount} on ${sideName(side)} at ${stake.multiplier}x`,
      );
      if (res.error) return res.error;

      if (!(await saveRound(row, next))) {
        // The round moved on under us — hand the chips straight back.
        const refund = await applyNet(admin, user.id, row.casino_id, amount, "Tug of War: stake refunded");
        return json({ error: "The rope moved before your stake landed — try again", balance: refund.balance }, 409);
      }
      return json(sanitize(next, row.id, res.balance!));
    }

    if (body.action === "pull") {
      const { round_id } = body as { round_id: string };
      const row = await loadRound(round_id);
      if (!row) return json({ error: "Round not found" }, 404);
      if (row.status === "complete") return json({ error: "Round already finished" }, 400);

      let next: RoundState;
      try {
        next = pull(row.state);
      } catch (e) {
        return json({ error: (e as Error).message }, 400);
      }
      if (!(await saveRound(row, next))) return json({ error: "Round changed — try again" }, 409);

      let balance: number;
      if (next.status === "complete" && (next.payout ?? 0) > 0) {
        const res = await applyNet(
          admin,
          user.id,
          row.casino_id,
          next.payout!,
          `Tug of War: ${sideName(next.winner!)} won${next.knockout ? " by knockout" : next.clinched ? ` (clinched after pull ${next.done})` : ""}`,
        );
        if (res.error) return res.error;
        balance = res.balance!;
      } else {
        balance = await currentBalance(row.casino_id);
      }
      return json(sanitize(next, row.id, balance));
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
