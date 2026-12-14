import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { allowRequest, RATE_LIMIT_MESSAGE } from "../_shared/rateLimit.ts";
import { startGameRound, settleRoundStep } from "../_shared/settle.ts";
import {
  startRound,
  applyMove,
  sanitize,
  buildShoe,
  shuffle,
  roundMoney,
  type RoundState,
  type Move,
} from "./engine.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  // Let the browser cache the preflight so it isn't repeated before every action.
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

// Total chips the player paid in for a round (for transaction accounting).
function totalStaked(state: RoundState): number {
  return state.hands.reduce((sum, h) => sum + h.bet, 0) + state.insuranceBet;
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

    if (body.action === "start") {
      const { casino_id, casino_game_id, bet } = body as {
        casino_id: string;
        casino_game_id: string;
        bet: number;
      };

      // Membership/balance and bet limits don't depend on each other — fetch both at once.
      const [{ data: member }, { data: cg }] = await Promise.all([
        userClient
          .from("casino_members")
          .select("balance")
          .eq("casino_id", casino_id)
          .eq("user_id", user.id)
          .single(),
        admin
          .from("casino_games")
          .select("min_bet, max_bet")
          .eq("id", casino_game_id)
          .eq("casino_id", casino_id)
          .eq("game_type_id", "blackjack")
          .single(),
      ]);
      if (!member) return json({ error: "You are not a member of this casino" }, 403);
      if (!cg) return json({ error: "Game not found" }, 400);
      if (typeof bet !== "number" || !isFinite(bet) || bet <= 0) {
        return json({ error: "Invalid bet" }, 400);
      }
      const validBet = roundMoney(bet);
      if (validBet < Number(cg.min_bet) || validBet > Number(cg.max_bet)) {
        return json({ error: `Bet must be between ${cg.min_bet} and ${cg.max_bet}` }, 400);
      }
      if (validBet > member.balance) return json({ error: "Insufficient balance" }, 400);

      const state = startRound({ shoe: shuffle(buildShoe(), rng), bet: validBet });

      // Deduct the stake now; credit any immediate (blackjack/peek) payout.
      // start_game_round replaces any unfinished round, inserts this one and
      // settles the money in one transaction.
      const complete = state.status === "complete";
      const credited = complete
        ? roundMoney(state.hands.reduce((s, h) => s + (h.payout ?? 0), 0) + state.insurancePayout)
        : 0;
      const started = await startGameRound(admin, "blackjack_rounds", casino_id, user.id, state, state.status, {
        gameTypeId: "blackjack",
        stake: validBet,
        payout: credited,
        description: "Blackjack bet",
        payoutDescription: complete ? "Blackjack payout" : null,
      });
      if (!started.ok) return json({ error: started.error }, started.status);

      return json(sanitize(state, started.value.roundId, started.value.balance));
    }

    if (body.action === "action") {
      const { round_id, move } = body as { round_id: string; move: Move };

      const { data: round } = await admin
        .from("blackjack_rounds")
        .select("*")
        .eq("id", round_id)
        .eq("user_id", user.id)
        .single();
      if (!round) return json({ error: "Round not found" }, 404);
      if (round.status === "complete") return json({ error: "Round already finished" }, 400);

      const prev = round.state as RoundState;
      const stakedBefore = totalStaked(prev);

      let next: RoundState;
      try {
        next = applyMove(prev, move);
      } catch (e) {
        return json({ error: (e as Error).message }, 400);
      }

      // Additional stake required by double/split/insurance.
      const extraStake = roundMoney(totalStaked(next) - stakedBefore);
      const complete = next.status === "complete";
      const credited = complete
        ? roundMoney(next.hands.reduce((s, h) => s + (h.payout ?? 0), 0) + next.insurancePayout)
        : 0;

      // Saves the move only if the round is still at the version read, takes
      // any extra stake (refused if the balance can't cover it) and credits
      // any payout — all in one transaction, so a doubled request pays once.
      const settled = await settleRoundStep(admin, "blackjack_rounds", round_id, user.id, round.version, next, next.status, {
        gameTypeId: "blackjack",
        stake: extraStake,
        payout: credited,
        description: extraStake > 0 ? `Blackjack ${move}` : null,
        payoutDescription: complete ? "Blackjack payout" : null,
      });
      if (!settled.ok) {
        const error = settled.status === 400 ? "Insufficient balance for that move" : settled.error;
        return json({ error }, settled.status);
      }

      return json(sanitize(next, round_id, settled.value));
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
