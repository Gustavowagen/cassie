import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { allowRequest, RATE_LIMIT_MESSAGE } from "../_shared/rateLimit.ts";
import { settleGame } from "../_shared/settle.ts";
import { dropPath, bucketFor, multiplierFor, isRisk, roundMoney, ROWS } from "./engine.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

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
    const { casino_id, casino_game_id, bet, risk } = body as {
      casino_id: string;
      casino_game_id: string;
      bet: number;
      risk: unknown;
    };

    if (!isRisk(risk)) return json({ error: "Invalid risk" }, 400);
    if (typeof bet !== "number" || !isFinite(bet) || bet <= 0) {
      return json({ error: "Invalid bet" }, 400);
    }

    const { data: cg } = await admin
      .from("casino_games")
      .select("min_bet, max_bet")
      .eq("id", casino_game_id)
      .eq("casino_id", casino_id)
      .eq("game_type_id", "plinko")
      .single();
    if (!cg) return json({ error: "Game not found" }, 400);
    const validBet = roundMoney(bet);
    if (validBet < Number(cg.min_bet) || validBet > Number(cg.max_bet)) {
      return json({ error: `Bet must be between ${cg.min_bet} and ${cg.max_bet}` }, 400);
    }

    const path = dropPath(rng);
    const bucket = bucketFor(path);
    const multiplier = multiplierFor(risk, bucket);
    const payout = roundMoney(validBet * multiplier);
    // The client can drop several balls at once, which fires this function
    // concurrently for the same player. settle_game locks the member row, so
    // each drop sees the previous one's committed balance — no lost updates,
    // and the stake must be covered before any payout is added.
    const settled = await settleGame(admin, casino_id, user.id, {
      gameTypeId: "plinko",
      stake: validBet,
      payout,
      description: `Plinko: ${risk} risk, ${ROWS} rows, landed ${multiplier}x`,
    });
    if (!settled.ok) return json({ error: settled.error }, settled.status);
    const balance = settled.value;

    // `path` drives the client's drop animation, so the ball is seen to land in
    // the bucket the server already picked.
    return json({ path, bucket, risk, multiplier, payout, won: payout > validBet, balance });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
