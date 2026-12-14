import type { DailySpinSettings } from "../lib/dailySpin";

export interface CasinoTheme {
  primaryColor: string;
  backgroundUrl: string | null;
}

/**
 * Owner-configurable features that are not games. A namespace, not a one-off:
 * the next non-game feature an owner can tune goes in here too.
 */
export interface SpecialFeaturesSettings {
  dailySpin?: DailySpinSettings;
  recentWins?: RecentWinsSettings;
  leaderboard?: LeaderboardSettings;
}

export type LeaderboardMetric = "net_profit" | "biggest_win" | "win_count" | "balance";
export type LeaderboardPeriod = "day" | "week" | "month" | "all";

/**
 * Lobby Leaderboard card + ranking. Absent means the defaults (see
 * resolveLeaderboard). get_leaderboard (migration 066) reads the same keys, so
 * everything but the card text is enforced server-side.
 */
export interface LeaderboardSettings {
  enabled: boolean;
  title: string;
  /** Empty means a subtitle derived from the period ("Top players this week"). */
  subtitle: string;
  metric: LeaderboardMetric;
  /** Rolling window; ignored by the balance metric. */
  period: LeaderboardPeriod;
  /** How many players are listed (3-50). */
  size: number;
  /** Leave the owner, admins and agents out of the ranking. */
  excludeStaff: boolean;
  /** Show the viewer's own rank below the list when they are outside it. */
  showMyRank: boolean;
}

/** One row of the get_leaderboard RPC. */
export interface LeaderboardRow {
  rank: number;
  username: string;
  avatar_url: string | null;
  value: number;
  is_me: boolean;
}

/** Lobby "Recent wins" strip. Absent means the defaults (see resolveRecentWins). */
export interface RecentWinsSettings {
  enabled: boolean;
  /** Smallest win (in chips) the strip lists. Enforced by get_recent_wins. */
  minAmount: number;
  showDate: boolean;
}

/** One row of the get_recent_wins RPC. */
export interface RecentWin {
  id: string;
  username: string;
  avatar_url: string | null;
  amount: number;
  game_type_id: string;
  game_name: string;
  created_at: string;
}

export interface CasinoSettings {
  startingBalance: number;
  allowPublicJoin: boolean;
  maxMembers: number;
  // Absent on every casino created before Daily Spin shipped. A missing key
  // resolves (via resolveDailySpin) to the default wheel with enabled:false,
  // so nothing appears in an existing lobby until an owner opts in.
  specialFeatures?: SpecialFeaturesSettings;
  // Lobby banner carousel (Settings → Club Appearance). Absent = the Olympus
  // banner on its own, which is what every club showed before this existed.
  lobbyBanners?: LobbyBannersSettings;
}

/** One carousel slide: a bundled preset, optionally retitled, optionally pinned to a game instance. */
export interface LobbyBannerSlide {
  presetId: string;
  title?: string;
  tag?: string;
  /**
   * casino_games id the Play button opens — any game in the club, not just the
   * preset's own. null = no button (a plain image + text banner). Absent = the
   * first playable table of the preset's game type.
   */
  gameId?: string | null;
}

export interface LobbyBannersSettings {
  enabled: boolean;
  /** Up to 5, shown in this order. */
  slides: LobbyBannerSlide[];
  /** Seconds each slide stays up before the carousel moves on. */
  intervalSec: number;
}

/** Mirror of the daily-spin edge function's success response. */
export interface DailySpinResult {
  /** Which slice the wheel must stop on — chosen by the server, not derived. */
  segmentIndex: number;
  label: string;
  amount: number;
  /** Authoritative balance after the credit. */
  balance: number;
  nextSpinAt: string;
}

export interface Casino {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  join_code: string;
  description: string | null;
  rules: string | null;
  theme: CasinoTheme;
  settings: CasinoSettings;
  is_active: boolean;
  is_private: boolean;
  member_count: number;
  created_at: string;
}

export interface CasinoMemberWithProfile {
  id: string;
  casino_id: string;
  user_id: string;
  balance: number;
  role: "member" | "admin" | "agent";
  agent_id: string | null;
  joined_at: string;
  last_played_at: string | null;
  /** Null until the member's first daily spin. Drives the cooldown. */
  last_daily_spin_at: string | null;
  profile: { username: string | null; avatar_url: string | null } | null;
}

export interface Profile {
  id: string;
  username: string | null;
  avatar_url: string | null;
}

export interface CasinoMember {
  id: string;
  casino_id: string;
  user_id: string;
  balance: number;
  role: "member" | "admin" | "agent";
  agent_id: string | null;
  joined_at: string;
  last_played_at: string | null;
  /** Null until the member's first daily spin. Drives the cooldown. */
  last_daily_spin_at: string | null;
}

export interface GameType {
  id: string;
  name: string;
  description: string | null;
  min_bet: number;
  max_bet: number;
}

export interface CasinoGame {
  id: string;
  casino_id: string;
  game_type_id: string;
  custom_name: string;
  is_active: boolean;
  // Drives the lobby's home "Featured Games" section — category browsing
  // ignores this and always shows every game in the category.
  is_featured: boolean;
  min_bet: number;
  max_bet: number;
  settings: Record<string, unknown>;
}

// Shape of CasinoGame.settings for a slots instance.
export interface SlotsInstanceSettings {
  rewardMode?: "single_row" | "full_board";
  // Picked from a fixed menu (0%-5% in 1% steps), never freely typed.
  // Missing/off-menu defaults to 0.02 (2%), both here and server-side in
  // the slots edge function (supabase/functions/slots/engine.ts's
  // HOUSE_EDGE_OPTIONS / DEFAULT_HOUSE_EDGE).
  houseEdge?: 0 | 0.01 | 0.02 | 0.03 | 0.04 | 0.05;
  // Visual design id from src/lib/slotsDesigns.ts. Missing defaults to
  // DEFAULT_SLOTS_DESIGN_ID ("default"). Never affects odds/payouts.
  design?: string;
  // Missing defaults to "5x3" (today's board), both here and server-side
  // in supabase/functions/slots/engine.ts's DEFAULT_BOARD_SIZE. Gates
  // which rewardMode values are allowed — see engine.ts's
  // ALLOWED_REWARD_MODES, enforced authoritatively server-side.
  boardSize?: SlotBoardSize;
}

// Mirror of the edge function's sanitized output (engine.ts BlackjackState).
export type Rank = "A"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9"|"10"|"J"|"Q"|"K";
export type Suit = "S"|"H"|"D"|"C";
export interface Card { rank: Rank; suit: Suit }
export type Move = "hit"|"stand"|"double"|"split"|"insurance";
export type BlackjackStatus = "player_turn"|"dealer_turn"|"complete";
export type BlackjackOutcome = "win"|"lose"|"push"|"blackjack";

export interface BlackjackHandView {
  cards: Card[];
  value: number;
  soft: boolean;
  bet: number;
  doubled: boolean;
  outcome?: BlackjackOutcome;
  payout?: number;
}
export interface BlackjackState {
  roundId: string;
  status: BlackjackStatus;
  dealer: { cards: Card[]; value: number | null; soft: boolean; hidden: boolean };
  hands: BlackjackHandView[];
  activeHand: number;
  legalActions: Move[];
  insuranceOffered: boolean;
  balance: number;
}

export type DiceDirection = "under" | "over";

export interface DiceResult {
  roll: number;
  target: number;
  direction: DiceDirection;
  winChance: number;
  multiplier: number;
  won: boolean;
  payout: number;
  balance: number;
}

export interface ChipTransaction {
  id: string;
  user_id: string;
  username: string | null;
  admin_id: string | null;
  admin_username: string | null;
  amount: number;
  balance_after: number;
  created_at: string;
}

export type ChipRequestStatus = "pending" | "accepted" | "denied";

export interface ChipRequest {
  id: string;
  user_id: string;
  username: string | null;
  amount: number;
  created_at: string;
}

export type JoinRequestStatus = "pending" | "accepted" | "denied" | "cancelled";

export interface JoinRequest {
  id: string;
  user_id: string;
  username: string | null;
  created_at: string;
}

export interface MyJoinRequest {
  id: string;
  status: JoinRequestStatus;
  created_at: string;
}

export type NotificationType =
  | "chip_request_created"
  | "chip_request_accepted"
  | "chip_request_denied"
  | "join_request_created"
  | "join_request_accepted"
  | "join_request_denied";

export interface AppNotification {
  id: string;
  type: NotificationType;
  payload: { request_id: string; amount?: number; requester_username?: string };
  read_at: string | null;
  created_at: string;
}

export type SlotSymbolId = "dot" | "square" | "diamond" | "star" | "seven";

export type SlotBoardSize = "3x3" | "3x4" | "5x3" | "3x6" | "4x6";

// One reel = one column, top-to-bottom; length always equals the board's
// row count (3 for every size except 4x6, which has 4).
export type SlotReel = SlotSymbolId[];

export interface SlotWin {
  symbol: SlotSymbolId;
  count: number;
  // Reel indices (0-based) holding the winning symbol — not necessarily
  // contiguous or left-aligned, since matches are scatter-style.
  positions: number[];
}

// Full-board mode win: count spans every row, so positions need a row
// index alongside the reel index — kept as a separate type from SlotWin
// rather than unifying, so single-row's shape stays untouched. Every
// symbol has its own threshold and wins independently (see
// supabase/functions/slots/engine.ts), so `wins` holds every symbol that
// independently qualified this spin — normally length 0-1, occasionally
// more when multiple different symbols each clear their own threshold at
// once. Each entry carries its own `count`, since different symbols can
// qualify at different counts in the same spin.
export interface FullBoardSlotWin {
  wins: { symbol: SlotSymbolId; count: number; positions: { reel: number; row: number }[] }[];
}

// Mirror of the edge function's response (supabase/functions/slots/engine.ts).
export interface SlotsResult {
  reels: SlotReel[];
  win: SlotWin | FullBoardSlotWin | null;
  rewardMode: "single_row" | "full_board";
  boardSize: SlotBoardSize;
  bet: number;
  payout: number;
  balance: number;
}

// --- Tumble ---------------------------------------------------------------
//
// Mirrors supabase/functions/tumble/engine.ts. Tumble reuses the slots symbol
// ids (and therefore the slotsDesigns skins), but is otherwise its own game:
// a fixed 5x6 board, full-board wins only, and a cascade where winning
// symbols pop and fresh ones rain down until nothing qualifies.

/**
 * A multiplier cell. Drops into the board exactly like the five paying
 * symbols above (same odds mechanism, same fall/pop animation) but never
 * counts toward any symbol's threshold and never pays on its own — see
 * TumbleStep.xValue. Distinguish from a plain symbol with `typeof cell ===
 * "string"`.
 */
export interface TumbleXCell {
  id: "x";
  value: number;
}

/** One board cell: a plain symbol id, or a tagged multiplier cell. */
export type TumbleBoardCell = SlotSymbolId | TumbleXCell;

// board[col][row], row 0 = top.
export type TumbleBoard = TumbleBoardCell[][];

export interface TumbleCell {
  col: number;
  row: number;
}

export interface TumbleWin {
  symbol: SlotSymbolId;
  count: number;
  tier: number;
  /** Pay multiplier for this symbol alone, already house-edge scaled. */
  pay: number;
  positions: TumbleCell[];
}

/** One cascade step: the board that scored, what it paid, what popped. */
export interface TumbleStep {
  /** The board this step scored, before anything popped. X cells (and their
   *  rolled values) live directly on it — nothing else carries their position. */
  board: TumbleBoard;
  wins: TumbleWin[];
  /** Sum of every X currently on the board this step. 0 when none landed. */
  xValue: number;
  pay: number;
}

export interface TumbleRound {
  steps: TumbleStep[];
  /** The board left once nothing qualified — the opening board on a loss. */
  finalBoard: TumbleBoard;
  /** Summed pay of every step, edge-scaled. A bet multiplier, not chips. */
  basePay: number;
  /** Sum of every step's xValue, or 1 when none landed all round. X symbols
   *  never pay alone. */
  multiplier: number;
  totalMultiplier: number;
}

export interface TumbleResult {
  round: TumbleRound;
  bet: number;
  payout: number;
  balance: number;
}

// A purchasable batch of pre-paid spins at a chosen stake. Buying N spins at
// stake S costs exactly N x S -- same odds/house edge as a manual spin, just
// prepaid and auto-played. Mirrors supabase/functions/tumble/engine.ts's
// resolveFreeSpinsSettings, which is the authoritative source of these
// values (this type describes the shape only).
export interface TumbleFreeSpinsSettings {
  enabled: boolean;
  // Bounds on the TOTAL COST of one purchase, not the per-spin stake -- the
  // player picks a price and the per-spin stake is derived from it
  // (cost / spinsPerPurchase). Floor is always
  // FREE_SPINS_MIN_COST_FLOOR (0.1), never lower, regardless of the
  // instance's regular min_bet -- enforced both in GameSettingsModal.tsx and
  // server-side.
  minCost: number;
  // >= minCost, capped at FREE_SPINS_MAX_COST_CEILING (10,000,000).
  maxCost: number;
  // Integer, 1-50.
  spinsPerPurchase: number;
}

// Shape of CasinoGame.settings for a tumble instance. Board size and reward
// mode are fixed by the game, so unlike slots there is nothing to configure
// but the edge, the skin, and (optionally) free spins.
export interface TumbleInstanceSettings {
  // Fixed menu of 1%-5% in 1% steps — note there is no 0% option, unlike
  // slots. Missing/off-menu defaults to 0.03, both here and server-side in
  // supabase/functions/tumble/engine.ts (HOUSE_EDGE_OPTIONS /
  // DEFAULT_HOUSE_EDGE), which is the authoritative gate.
  houseEdge?: 0.01 | 0.02 | 0.03 | 0.04 | 0.05;
  // Visual design id from src/lib/slotsDesigns.ts, shared with slots.
  // Missing defaults to DEFAULT_SLOTS_DESIGN_ID. Never affects odds.
  design?: string;
  // Missing/invalid defaults to { enabled: false, minCost: 0.1, maxCost: ...,
  // spinsPerPurchase: 10 }, resolved authoritatively server-side by
  // resolveFreeSpinsSettings in supabase/functions/tumble/engine.ts. A config
  // saved before 2026-08-30 carries minBet/maxBet instead; those are read as
  // costs, see resolveFreeSpinsSettings.
  freeSpins?: TumbleFreeSpinsSettings;
}

// Mirror of the edge function's buy_free_spins response.
export interface TumbleFreeSpinsResult {
  rounds: TumbleRound[];
  // The per-spin stake the chosen price bought: cost / spinsPerPurchase,
  // deliberately unrounded so it divides the price exactly.
  bet: number;
  // The total price the player chose, and exactly what was charged.
  cost: number;
  // Summed payout across every round in the batch.
  payout: number;
  // Authoritative final balance after cost and payout are both applied.
  balance: number;
}

export type PlinkoRisk = "low" | "medium" | "high";

export interface PlinkoResult {
  /** One left (0) / right (1) deflection per row — replayed as the drop animation. */
  path: (0 | 1)[];
  bucket: number;
  risk: PlinkoRisk;
  multiplier: number;
  payout: number;
  won: boolean;
  balance: number;
}

export type MinesOutcome = "cashed_out" | "hit_mine" | "cleared";

export interface MinesState {
  roundId: string;
  status: "active" | "complete";
  minesCount: number;
  bet: number;
  revealed: number[];
  mines: number[] | null;
  outcome?: MinesOutcome;
  multiplier: number;
  nextMultiplier: number | null;
  payout: number | null;
  balance: number;
}

// ----------------------------------------------------------------- olympus

// Gates of Olympus. Unlike every other game here, the round/board/step types
// are not re-declared — they are exported by the engine itself
// (supabase/functions/olympus/engine.ts, re-exported through
// src/lib/olympusEngine.ts), which the client imports directly, so there is
// nothing to keep in sync. Only the request/response envelopes live here.
import type { OlympusRound, OlyFreeSpinsBatch } from "../lib/olympusEngine";

/** Mirror of the edge function's default `spin` response. */
export interface OlympusResult {
  round: OlympusRound;
  bet: number;
  payout: number;
  /** Authoritative balance after the bet and any payout are both applied. */
  balance: number;
}

/** Mirror of the edge function's `buy_free_spins` response. */
export interface OlympusFreeSpinsResult {
  batch: OlyFreeSpinsBatch;
  /** The per-spin stake the player chose. */
  bet: number;
  /**
   * What the batch actually cost, computed server-side from the stake — never
   * sent by the client, since the price is fixed by the maths that keeps the
   * feature at the same RTP as a base spin.
   */
  cost: number;
  spins: number;
  payout: number;
  balance: number;
}

/**
 * Shape of CasinoGame.settings for an olympus instance. The board, the
 * paytable, the free-spins count and the batch price are all fixed by the
 * game, so there is nothing to configure but the edge and whether the feature
 * buy is offered at all.
 */
export interface OlympusInstanceSettings {
  /**
   * Fixed menu of 1%, 3% or 5% — no 0% option. Missing/off-menu (including
   * a 2% or 4% saved under the old menu) defaults to 0.03, resolved
   * authoritatively by resolveHouseEdge in supabase/functions/olympus/engine.ts.
   */
  houseEdge?: 0.01 | 0.03 | 0.05;
  /**
   * Missing defaults to ENABLED — the feature buy is part of the game, not an
   * extra, so a freshly enabled row plays the whole thing. Only an explicit
   * `enabled: false` turns it off. See freeSpinsEnabled in the engine.
   */
  freeSpins?: { enabled: boolean };
}
