// Tug of War engine. Deno-free and Supabase-free so the client can import it
// too (src/lib/tugOfWar.ts re-exports it): the odds the stake buttons show
// are computed by the same code the server settles with.
//
// A round is up to PULLS pulls. Each pull moves the marker one step toward
// Red or Blue, 50/50. Reaching KO steps on either side wins outright;
// otherwise the side the marker sits on after the last pull wins. PULLS is
// odd, so the marker can never finish on 0 and there are no draws.
//
// A round also ends the moment it is decided: once the leader is further
// ahead than the trailing side can make up in the pulls left, nothing the
// rest of the pulls do can change the winner (or any payout, since stakes
// close on a decided side), so they aren't played.
//
// Players stake on either side at any point between pulls. Each stake locks
// the multiplier offered at that moment: the side's exact win chance from the
// current position, less HOUSE_EDGE. Every stake therefore carries the same
// edge, however late it is placed.

export type Rng = () => number;
export type Side = "red" | "blue";

export const PULLS = 9;
export const KO = 5;
export const HOUSE_EDGE = 0.03;
export const MAX_MULTIPLIER = 100;
// A stake that would pay back less than this is not offered at all.
export const MIN_MULTIPLIER = 1.01;

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

// pos > 0 means the marker is that many steps toward Red.
const memo = new Map<string, number>();

/** Red's exact chance of winning with `pullsLeft` pulls to go from `pos`. */
export function redWinChance(pullsLeft: number, pos: number): number {
  if (pos >= KO) return 1;
  if (pos <= -KO) return 0;
  if (pullsLeft <= 0) return pos > 0 ? 1 : 0;
  const key = `${pullsLeft}:${pos}`;
  let p = memo.get(key);
  if (p === undefined) {
    p = 0.5 * (redWinChance(pullsLeft - 1, pos + 1) + redWinChance(pullsLeft - 1, pos - 1));
    memo.set(key, p);
  }
  return p;
}

export function winChance(side: Side, pullsLeft: number, pos: number): number {
  const red = redWinChance(pullsLeft, pos);
  return side === "red" ? red : 1 - red;
}

/**
 * Multiplier offered on `side` right now, floored to 2 decimals, or null when
 * the side is already decided either way (or would pay under MIN_MULTIPLIER).
 */
export function offeredMultiplier(side: Side, pullsLeft: number, pos: number): number | null {
  const p = winChance(side, pullsLeft, pos);
  if (p <= 0 || p >= 1) return null;
  const m = Math.floor(((1 - HOUSE_EDGE) / p) * 100) / 100;
  if (m < MIN_MULTIPLIER) return null;
  return Math.min(m, MAX_MULTIPLIER);
}

export interface Stake {
  side: Side;
  amount: number;
  multiplier: number;
  /** Pulls already made when the stake was placed (0 = before the first). */
  atPull: number;
}

export interface RoundState {
  /** Every pull, drawn when the round starts. Only `pulls.slice(0, done)` is ever shown. */
  pulls: Side[];
  done: number;
  pos: number;
  stakes: Stake[];
  status: "active" | "complete";
  winner?: Side;
  knockout?: boolean;
  /** Ended early because the leader could no longer be caught (and not by knockout). */
  clinched?: boolean;
  payout?: number;
}

export function drawPulls(rng: Rng): Side[] {
  return Array.from({ length: PULLS }, () => (rng() < 0.5 ? "red" : "blue"));
}

function isSide(v: unknown): v is Side {
  return v === "red" || v === "blue";
}

export function addStake(prev: RoundState, side: Side, amount: number): RoundState {
  if (prev.status !== "active") throw new Error("Round is already complete");
  if (!isSide(side)) throw new Error("Pick Red or Blue");
  if (!(amount > 0)) throw new Error("Invalid stake");
  const multiplier = offeredMultiplier(side, PULLS - prev.done, prev.pos);
  if (multiplier === null) throw new Error(`${side === "red" ? "Red" : "Blue"} can't be backed any more this round`);
  return {
    ...prev,
    stakes: [...prev.stakes, { side, amount: roundMoney(amount), multiplier, atPull: prev.done }],
  };
}

export function startRound(opts: { side: Side; amount: number; rng: Rng }): RoundState {
  const fresh: RoundState = { pulls: drawPulls(opts.rng), done: 0, pos: 0, stakes: [], status: "active" };
  return addStake(fresh, opts.side, opts.amount);
}

export function payoutFor(stakes: Stake[], winner: Side): number {
  return roundMoney(
    stakes.filter((s) => s.side === winner).reduce((sum, s) => sum + s.amount * s.multiplier, 0),
  );
}

export function pull(prev: RoundState): RoundState {
  if (prev.status !== "active") throw new Error("Round is already complete");
  const side = prev.pulls[prev.done];
  const pos = prev.pos + (side === "red" ? 1 : -1);
  const done = prev.done + 1;
  const state: RoundState = { ...prev, pos, done };
  const knockout = Math.abs(pos) >= KO;
  const red = redWinChance(PULLS - done, pos);
  if (red === 0 || red === 1) {
    const winner: Side = red === 1 ? "red" : "blue";
    state.status = "complete";
    state.winner = winner;
    state.knockout = knockout;
    state.clinched = !knockout && done < PULLS;
    state.payout = payoutFor(prev.stakes, winner);
  }
  return state;
}

/** What the client is allowed to see: future pulls stay on the server. */
export interface TugState {
  roundId: string;
  status: "active" | "complete";
  pos: number;
  done: number;
  history: Side[];
  stakes: Stake[];
  odds: Record<Side, { chance: number; multiplier: number | null }>;
  winner: Side | null;
  knockout: boolean;
  clinched: boolean;
  payout: number | null;
  balance: number;
}

export function sanitize(state: RoundState, roundId: string, balance: number): TugState {
  const left = PULLS - state.done;
  const live = state.status === "active";
  return {
    roundId,
    status: state.status,
    pos: state.pos,
    done: state.done,
    history: state.pulls.slice(0, state.done),
    stakes: state.stakes,
    odds: {
      red: { chance: winChance("red", left, state.pos), multiplier: live ? offeredMultiplier("red", left, state.pos) : null },
      blue: { chance: winChance("blue", left, state.pos), multiplier: live ? offeredMultiplier("blue", left, state.pos) : null },
    },
    winner: state.winner ?? null,
    knockout: state.knockout ?? false,
    clinched: state.clinched ?? false,
    payout: state.payout ?? null,
    balance,
  };
}
