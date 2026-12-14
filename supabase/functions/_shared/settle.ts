// Atomic balance changes for every game edge function (migration 070).
//
// Never read the balance, compute a new one here and write it back: two
// overlapping requests overwrite each other. These RPCs lock the member row,
// refuse a stake the balance can't cover, apply balance - stake + payout and
// write the ledger in one transaction. The round variants also advance the
// round row in that transaction, only if it is still at the version read and
// not complete, so a double cash-out pays once.
//
// Ledger shape: with no payoutDescription, one net row (payout - stake), only
// if description is set. With payoutDescription, a stake row (if stake > 0)
// then a gross payout row.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface Money {
  gameTypeId: string;
  stake: number;
  payout: number;
  description: string | null;
  payoutDescription?: string | null;
}

export type SettleResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

function fail<T>(message: string): SettleResult<T> {
  if (/insufficient/i.test(message)) return { ok: false, status: 400, error: "Insufficient balance" };
  if (/not a member/i.test(message)) return { ok: false, status: 403, error: "You are not a member of this casino" };
  if (/round changed/i.test(message)) return { ok: false, status: 409, error: "Round changed — try again" };
  if (/one_active_idx|duplicate key/i.test(message)) {
    return { ok: false, status: 409, error: "A round is already starting — try again" };
  }
  return { ok: false, status: 500, error: message };
}

/** Synchronous rounds, and any one-off balance change. Returns the new balance. */
export async function settleGame(
  admin: SupabaseClient,
  casinoId: string,
  userId: string,
  m: Money,
): Promise<SettleResult<number>> {
  const { data, error } = await admin.rpc("settle_game", {
    p_casino_id: casinoId,
    p_user_id: userId,
    p_game_type_id: m.gameTypeId,
    p_stake: m.stake,
    p_payout: m.payout,
    p_description: m.description,
    p_payout_description: m.payoutDescription ?? null,
  });
  if (error) return fail(error.message);
  return { ok: true, value: Number(data) };
}

/** Replaces any unfinished round with a new one and settles its stake. */
export async function startGameRound(
  admin: SupabaseClient,
  table: "mines_rounds" | "blackjack_rounds",
  casinoId: string,
  userId: string,
  state: unknown,
  status: string,
  m: Money,
): Promise<SettleResult<{ roundId: string; balance: number }>> {
  const { data, error } = await admin.rpc("start_game_round", {
    p_table: table,
    p_casino_id: casinoId,
    p_user_id: userId,
    p_state: state,
    p_status: status,
    p_game_type_id: m.gameTypeId,
    p_stake: m.stake,
    p_payout: m.payout,
    p_description: m.description,
    p_payout_description: m.payoutDescription ?? null,
  });
  if (error) return fail(error.message);
  const row = data as { round_id: string; balance: number };
  return { ok: true, value: { roundId: row.round_id, balance: Number(row.balance) } };
}

/** Advances an active round from `expectedVersion` and settles its money. */
export async function settleRoundStep(
  admin: SupabaseClient,
  table: "mines_rounds" | "blackjack_rounds" | "tug_rounds",
  roundId: string,
  userId: string,
  expectedVersion: number,
  state: unknown,
  status: string,
  m: Money,
): Promise<SettleResult<number>> {
  const { data, error } = await admin.rpc("settle_round_step", {
    p_table: table,
    p_round_id: roundId,
    p_user_id: userId,
    p_expected_version: expectedVersion,
    p_state: state,
    p_status: status,
    p_game_type_id: m.gameTypeId,
    p_stake: m.stake,
    p_payout: m.payout,
    p_description: m.description,
    p_payout_description: m.payoutDescription ?? null,
  });
  if (error) return fail(error.message);
  return { ok: true, value: Number(data) };
}
