export type Rng = () => number;
export type SymbolId = "dot" | "square" | "diamond" | "star" | "seven";
export type RunLength = 3 | 4 | 5;

interface SymbolDef {
  id: SymbolId;
  // Probability a single reel stop lands on this symbol. Every visible cell
  // (top/mid/bottom, all 5 reels) is an independent draw from this
  // distribution — weights across SYMBOLS sum to 1.
  weight: number;
  // Total return multiplier (stake included) for landing this many of the
  // symbol among the 5 reels (scatter-style, any arrangement), e.g.
  // pay[3] = 1 means any 3-of-a-kind pays 1x bet.
  pay: Record<RunLength, number>;
}

// Ordered low tier -> high tier. Rarer symbols pay more, matching the shape
// shown in the approved Neon Rush design mockup.
//
// Wins are "scatter" style: any 3+ of the same symbol on the payline count,
// regardless of position (see evaluateWin). That means a count of k can land
// in C(5,k) different arrangements instead of just 1 (left-aligned), so hit
// frequency for k=3,4 is far higher than a purely positional rule — pay[3]
// and pay[4] are scaled down accordingly to hold RTP steady (pay[5] needs no
// adjustment, since all 5 reels matching is the same event either way).
//
// For symbol i, P(exactly k matches among 5 reels) = C(5,k) * weight_i^k *
// (1 - weight_i)^(5-k). Summing that times pay_i[k] over all symbols and
// counts gives RTP ≈ 0.9471 (house edge ≈ 5.29%, hit frequency ≈ 41.5%) —
// see engine.test.ts, which recomputes this exactly and pins it.
export const SYMBOLS: SymbolDef[] = [
  { id: "dot", weight: 0.35, pay: { 3: 1, 4: 3, 5: 30 } },
  { id: "square", weight: 0.25, pay: { 3: 1.5, 4: 4, 5: 44 } },
  { id: "diamond", weight: 0.2, pay: { 3: 2, 4: 6, 5: 66 } },
  { id: "star", weight: 0.12, pay: { 3: 2.5, 4: 10, 5: 110 } },
  { id: "seven", weight: 0.08, pay: { 3: 4, 4: 18, 5: 220 } },
];

export const REEL_COUNT = 5;

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

// Weighted pick over SYMBOLS via cumulative distribution. The final entry is
// returned as a fallback for the r === sum-of-weights edge (float rounding),
// never as a silent bias — weights are authored to sum to exactly 1.
export function pickSymbol(rng: Rng): SymbolId {
  const r = rng();
  let cum = 0;
  for (const s of SYMBOLS) {
    cum += s.weight;
    if (r < cum) return s.id;
  }
  return SYMBOLS[SYMBOLS.length - 1].id;
}

export interface Reel {
  top: SymbolId;
  mid: SymbolId;
  bottom: SymbolId;
}

// Every visible cell is an independent weighted draw (15 rng() calls per
// spin). Only `mid` across all reels — the payline — feeds into the payout;
// top/bottom are cosmetic and never affect the outcome.
export function spin(rng: Rng): Reel[] {
  const reels: Reel[] = [];
  for (let i = 0; i < REEL_COUNT; i++) {
    reels.push({ top: pickSymbol(rng), mid: pickSymbol(rng), bottom: pickSymbol(rng) });
  }
  return reels;
}

export interface Win {
  symbol: SymbolId;
  count: RunLength;
  // Reel indices (0-based) holding the winning symbol — not necessarily
  // contiguous or left-aligned, since matches are scatter-style.
  positions: number[];
}

// Scatter rule: 3+ of the same symbol anywhere on the payline wins, not just
// a left-aligned consecutive run. At most one symbol can reach a count of 3+
// per spin (two symbols both doing so would need 6+ of the 5 reels), so
// there's no tie to break.
export function evaluateWin(reels: Reel[]): Win | null {
  const positionsBySymbol = new Map<SymbolId, number[]>();
  reels.forEach((reel, i) => {
    const positions = positionsBySymbol.get(reel.mid) ?? [];
    positions.push(i);
    positionsBySymbol.set(reel.mid, positions);
  });
  for (const [symbol, positions] of positionsBySymbol) {
    if (positions.length >= 3) {
      return { symbol, count: positions.length as RunLength, positions };
    }
  }
  return null;
}

export function payoutFor(win: Win | null, bet: number): number {
  if (!win) return 0;
  const symbol = SYMBOLS.find((s) => s.id === win.symbol)!;
  return roundMoney(bet * symbol.pay[win.count]);
}
