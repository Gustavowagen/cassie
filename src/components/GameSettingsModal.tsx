import { useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { HowToPlayEditor, type HowToPlayDraft } from "./HowToPlayEditor";
import { resolveHowToPlay } from "../lib/howToPlay";
import { SLOTS_DESIGNS, DEFAULT_SLOTS_DESIGN_ID, getSlotsDesign } from "../lib/slotsDesigns";
import {
  FREE_SPINS_COUNT as OLYMPUS_FREE_SPINS_COUNT,
  HOUSE_EDGE_OPTIONS as OLYMPUS_HOUSE_EDGE_OPTIONS,
  MAX_STAKE as OLYMPUS_MAX_STAKE,
  freeSpinsCostMultiplier,
} from "../lib/olympusEngine";

// Read off the engine rather than written down, so the admin copy cannot
// describe a price the game does not charge.
const OLYMPUS_FREE_SPINS_COST_MULTIPLIER = freeSpinsCostMultiplier();

const GLASS = "bg-background border border-white/10";
const CARD_GLOW = "shadow-[0_8px_32px_rgba(124,58,237,0.15)]";

const MIN_BET_FLOOR = 0.01;
const MAX_BET_CEILING = 10_000_000;

// Mirrors supabase/functions/tumble/engine.ts's FREE_SPINS_* constants. These
// bound the TOTAL COST of one free-spins purchase, not the per-spin stake:
// the player picks a price and the stake per spin is derived from it. —
// this UI is not the authority, the edge function re-clamps everything.
const FREE_SPINS_MIN_COST_FLOOR = 0.1;
const FREE_SPINS_MAX_COST_CEILING = MAX_BET_CEILING;
const FREE_SPINS_SPINS_MIN = 1;
const FREE_SPINS_SPINS_MAX = 50;
const DEFAULT_FREE_SPINS_COUNT = 10;

const REWARD_MODES = [
  {
    id: "single_row" as const,
    label: "Single row reward",
    description: "Win by matching symbols on the middle row.",
  },
  {
    id: "full_board" as const,
    label: "Full board reward",
    description: "Win by matching symbols anywhere on the board.",
  },
];

// Fixed menus — mirror each engine's HOUSE_EDGE_OPTIONS. Admins pick one of
// these; there's no free-entry field. Tumble deliberately has no 0% option
// (supabase/functions/tumble/engine.ts), so it gets its own list rather than
// sharing slots'.
const HOUSE_EDGE_OPTIONS = [0, 0.01, 0.02, 0.03, 0.04, 0.05] as const;
// Tumble's engine omits 0% deliberately. Olympus offers only 1/3/5% and reads
// its menu straight off its engine (OLYMPUS_HOUSE_EDGE_OPTIONS).
const NO_ZERO_HOUSE_EDGE_OPTIONS = [0.01, 0.02, 0.03, 0.04, 0.05] as const;
type HouseEdge = (typeof HOUSE_EDGE_OPTIONS)[number];

const BOARD_SIZES = [
  { id: "3x3" as const, label: "3×3", description: "Smallest board. Locked to single row." },
  { id: "3x4" as const, label: "3×4", description: "Locked to single row." },
  { id: "5x3" as const, label: "5×3 (Classic)", description: "Today's board. Single row or full board." },
  { id: "3x6" as const, label: "3×6", description: "Single row or full board." },
  { id: "4x6" as const, label: "4×6", description: "Largest board. Locked to full board." },
];
type BoardSize = (typeof BOARD_SIZES)[number]["id"];

// Mirrors supabase/functions/slots/engine.ts's ALLOWED_REWARD_MODES.
const ALLOWED_REWARD_MODES: Record<BoardSize, ("single_row" | "full_board")[]> = {
  "3x3": ["single_row"],
  "3x4": ["single_row"],
  "5x3": ["single_row", "full_board"],
  "3x6": ["single_row", "full_board"],
  "4x6": ["full_board"],
};

interface GameSettingsModalProps {
  title: string;
  imageUrl: string | undefined;
  gameTypeId: string;
  initialName: string;
  initialMinBet: number;
  initialMaxBet: number;
  initialSettings: Record<string, unknown>;
  onSave: (name: string, minBet: number, maxBet: number, settings: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}

export function GameSettingsModal({
  title,
  imageUrl,
  gameTypeId,
  initialName,
  initialMinBet,
  initialMaxBet,
  initialSettings,
  onSave,
  onClose,
}: GameSettingsModalProps) {
  // Both games skin themselves from slotsDesigns and expose a house-edge
  // menu; only slots also picks a board size and reward mode (Tumble's board
  // and full-board rule are fixed by the game).
  const isSlots = gameTypeId === "slots";
  const isTumble = gameTypeId === "tumble";
  // Olympus has an edge menu and a free-spins switch, but no skin: its board
  // is painted art, not a slotsDesigns palette. Its feature buy has nothing
  // to configure beyond on/off either — the batch is always 15 spins and its
  // price is fixed by the maths that holds it at the same RTP as a base spin
  // (freeSpinsCostMultiplier in supabase/functions/olympus/engine.ts), so an
  // admin has no price or count to set.
  const isOlympus = gameTypeId === "olympus";
  // Olympus caps its stake lower than every other game (its engine's
  // MAX_STAKE), since a free-spins batch costs 100x the stake.
  const maxBetCeiling = isOlympus ? OLYMPUS_MAX_STAKE : MAX_BET_CEILING;
  const hasSkin = isSlots || isTumble;
  const edgeOptions: readonly HouseEdge[] = isOlympus
    ? OLYMPUS_HOUSE_EDGE_OPTIONS
    : isTumble
      ? NO_ZERO_HOUSE_EDGE_OPTIONS
      : HOUSE_EDGE_OPTIONS;

  const [name, setName] = useState(initialName);
  const [minBetText, setMinBetText] = useState(String(initialMinBet));
  const [maxBetText, setMaxBetText] = useState(String(initialMaxBet));
  const initialBoardSize: BoardSize = BOARD_SIZES.some((b) => b.id === initialSettings.boardSize)
    ? (initialSettings.boardSize as BoardSize)
    : "5x3";
  const [boardSize, setBoardSize] = useState<BoardSize>(initialBoardSize);
  const [rewardMode, setRewardMode] = useState<"single_row" | "full_board">(() => {
    const allowed = ALLOWED_REWARD_MODES[initialBoardSize];
    return initialSettings.rewardMode === "full_board" && allowed.includes("full_board")
      ? "full_board"
      : allowed[0];
  });
  const [houseEdge, setHouseEdge] = useState<HouseEdge>(
    edgeOptions.includes(initialSettings.houseEdge as HouseEdge)
      ? (initialSettings.houseEdge as HouseEdge)
      : // Matches each engine's DEFAULT_HOUSE_EDGE.
        isTumble || isOlympus
        ? 0.03
        : 0.02
  );
  const [design, setDesign] = useState<string>(
    typeof initialSettings.design === "string" ? initialSettings.design : DEFAULT_SLOTS_DESIGN_ID
  );
  const initialFreeSpins =
    initialSettings.freeSpins && typeof initialSettings.freeSpins === "object"
      ? (initialSettings.freeSpins as Partial<{
          enabled: boolean;
          minCost: number;
          maxCost: number;
          // Pre-2026-08-30 field names, when these bounded the per-spin stake.
          // Read as costs, matching resolveFreeSpinsSettings server-side, so a
          // config saved back then opens here without a migration.
          minBet: number;
          maxBet: number;
          spinsPerPurchase: number;
        }>)
      : undefined;
  // Tumble's feature is opt-in; Olympus's is part of the game, so an
  // unconfigured row has it on. Both match their engine's own resolver.
  const [freeSpinsEnabled, setFreeSpinsEnabled] = useState(
    isOlympus ? initialFreeSpins?.enabled !== false : initialFreeSpins?.enabled === true
  );
  const [freeSpinsMinCostText, setFreeSpinsMinCostText] = useState(
    String(initialFreeSpins?.minCost ?? initialFreeSpins?.minBet ?? FREE_SPINS_MIN_COST_FLOOR)
  );
  const [freeSpinsMaxCostText, setFreeSpinsMaxCostText] = useState(
    String(initialFreeSpins?.maxCost ?? initialFreeSpins?.maxBet ?? initialMaxBet)
  );
  const [freeSpinsCountText, setFreeSpinsCountText] = useState(
    String(initialFreeSpins?.spinsPerPurchase ?? DEFAULT_FREE_SPINS_COUNT)
  );
  const [howToPlay, setHowToPlay] = useState<HowToPlayDraft>(() => resolveHowToPlay(initialSettings.howToPlay));
  const [view, setView] = useState<"settings" | "design">("settings");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleBoardSizeChange(next: BoardSize) {
    setBoardSize(next);
    const allowed = ALLOWED_REWARD_MODES[next];
    if (!allowed.includes(rewardMode)) setRewardMode(allowed[0]);
  }

  const trimmed = name.trim();
  const minBet = parseFloat(minBetText);
  const maxBet = parseFloat(maxBetText);
  const betRangeValid =
    isFinite(minBet) &&
    minBet >= MIN_BET_FLOOR &&
    isFinite(maxBet) &&
    maxBet <= maxBetCeiling &&
    maxBet >= minBet;
  const freeSpinsMinCost = parseFloat(freeSpinsMinCostText);
  const freeSpinsMaxCost = parseFloat(freeSpinsMaxCostText);
  const freeSpinsCount = parseInt(freeSpinsCountText, 10);
  // Only blocks Save while the toggle is on — a disabled section can't
  // block Save, so its numbers (however malformed) never gate the form.
  const freeSpinsValid =
    !freeSpinsEnabled ||
    isOlympus ||
    (isFinite(freeSpinsMinCost) &&
      freeSpinsMinCost >= FREE_SPINS_MIN_COST_FLOOR &&
      isFinite(freeSpinsMaxCost) &&
      freeSpinsMaxCost <= FREE_SPINS_MAX_COST_CEILING &&
      freeSpinsMaxCost >= freeSpinsMinCost &&
      Number.isInteger(freeSpinsCount) &&
      freeSpinsCount >= FREE_SPINS_SPINS_MIN &&
      freeSpinsCount <= FREE_SPINS_SPINS_MAX);
  const canSave = trimmed && betRangeValid && freeSpinsValid;

  async function handleSave() {
    if (!canSave || saving) return;
    setSaving(true);
    setError(null);
    try {
      const sanitizedFreeSpins = {
        enabled: freeSpinsEnabled,
        minCost: isFinite(freeSpinsMinCost) ? freeSpinsMinCost : FREE_SPINS_MIN_COST_FLOOR,
        maxCost: isFinite(freeSpinsMaxCost) ? freeSpinsMaxCost : initialMaxBet,
        spinsPerPurchase: Number.isInteger(freeSpinsCount) ? freeSpinsCount : DEFAULT_FREE_SPINS_COUNT,
      };
      const gameSettings: Record<string, unknown> = isSlots
        ? { ...initialSettings, rewardMode, houseEdge, design, boardSize }
        : isTumble
          ? { ...initialSettings, houseEdge, design, freeSpins: sanitizedFreeSpins }
          : isOlympus
            ? { ...initialSettings, houseEdge, freeSpins: { enabled: freeSpinsEnabled } }
            : initialSettings;
      // Blank how-to-play fields mean "built-in text", so store nothing then.
      const custom = resolveHowToPlay(howToPlay);
      const { howToPlay: _old, ...rest } = gameSettings;
      void _old;
      const settings = custom.description || custom.rules.length ? { ...rest, howToPlay: custom } : rest;
      await onSave(trimmed, minBet, maxBet, settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save game");
      setSaving(false);
    }
  }

  return (
    <div className={`rounded-2xl ${GLASS} ${CARD_GLOW} overflow-hidden flex-1 min-h-0 flex flex-col`}>
      <div className="flex items-start justify-between p-5 border-b border-white/10 shrink-0">
        {view === "design" ? (
          <button
            type="button"
            onClick={() => setView("settings")}
            className="flex items-center gap-1 font-semibold text-base text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
            Choose a design
          </button>
        ) : (
          <p className="font-semibold text-base">{title}</p>
        )}
        <button
          type="button"
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground transition-colors rounded-lg p-1"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {view === "design" ? (
        <div className="p-5 space-y-2 overflow-y-auto min-h-0">
          {SLOTS_DESIGNS.map((d) => {
            const selected = d.id === design;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setDesign(d.id);
                  setView("settings");
                }}
                className={`w-full flex items-center gap-3 text-left rounded-lg border px-3 py-2.5 transition-colors ${
                  selected ? "border-primary bg-primary/10" : "border-border hover:border-foreground/30"
                }`}
              >
                <div
                  className="h-12 w-12 shrink-0 rounded-md flex items-center justify-center gap-0.5"
                  style={{ background: d.preview.gradient, boxShadow: `inset 0 0 0 1px ${d.preview.accent}44` }}
                >
                  {d.preview.dotColors.slice(0, 3).map((c, i) => (
                    <span
                      key={i}
                      className="h-2 w-2 rounded-full"
                      style={{ background: c, boxShadow: `0 0 4px ${c}` }}
                    />
                  ))}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{d.name}</p>
                  <p className="text-xs text-muted-foreground">{d.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
      <div className="p-5 space-y-4 overflow-y-auto min-h-0">
        <div>
          <Label>Front image</Label>
          <div className="mt-1.5 rounded-xl border border-border overflow-hidden">
            {imageUrl && (
              <img src={imageUrl} alt="" className="h-32 w-full object-cover" />
            )}
            <button
              type="button"
              disabled
              className="w-full py-1.5 text-xs font-medium text-muted-foreground bg-black/20 cursor-not-allowed"
            >
              Change image — coming soon
            </button>
          </div>
        </div>

        <div>
          <Label htmlFor="game-settings-name">Name</Label>
          <Input
            id="game-settings-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Game name"
            className="mt-1.5"
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && handleSave()}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="game-settings-min-bet">Min bet</Label>
            <Input
              id="game-settings-min-bet"
              type="number"
              min={MIN_BET_FLOOR}
              max={maxBetCeiling}
              step="any"
              value={minBetText}
              onChange={(e) => setMinBetText(e.target.value)}
              className="mt-1.5"
              onKeyDown={(e) => e.key === "Enter" && handleSave()}
            />
          </div>
          <div>
            <Label htmlFor="game-settings-max-bet">Max bet</Label>
            <Input
              id="game-settings-max-bet"
              type="number"
              min={MIN_BET_FLOOR}
              max={maxBetCeiling}
              step="any"
              value={maxBetText}
              onChange={(e) => setMaxBetText(e.target.value)}
              className="mt-1.5"
              onKeyDown={(e) => e.key === "Enter" && handleSave()}
            />
          </div>
          {!betRangeValid && (
            <p className="col-span-2 text-xs text-destructive">
              Min bet must be at least {MIN_BET_FLOOR}, max bet can't exceed {maxBetCeiling.toLocaleString()}, and max bet must be at least the min bet.
            </p>
          )}
        </div>

        {hasSkin && (
          <div>
            <Label>Design</Label>
            <button
              type="button"
              onClick={() => setView("design")}
              className="mt-1.5 w-full flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:border-foreground/30"
            >
              <div
                className="h-10 w-10 shrink-0 rounded-md flex items-center justify-center gap-0.5"
                style={{
                  background: getSlotsDesign(design).preview.gradient,
                  boxShadow: `inset 0 0 0 1px ${getSlotsDesign(design).preview.accent}44`,
                }}
              >
                {getSlotsDesign(design).preview.dotColors.slice(0, 3).map((c, i) => (
                  <span
                    key={i}
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: c, boxShadow: `0 0 4px ${c}` }}
                  />
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{getSlotsDesign(design).name}</p>
                <p className="text-xs text-muted-foreground">Tap to change design</p>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
            </button>
          </div>
        )}

        {isSlots && (
          <div>
            <Label>Board Size</Label>
            <div className="mt-1.5 grid grid-cols-1 gap-2">
              {BOARD_SIZES.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => handleBoardSizeChange(b.id)}
                  className={`text-left rounded-lg border px-3 py-2 transition-colors ${
                    boardSize === b.id ? "border-primary bg-primary/10" : "border-border hover:border-foreground/30"
                  }`}
                >
                  <p className="text-sm font-medium">{b.label}</p>
                  <p className="text-xs text-muted-foreground">{b.description}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {isSlots && (
          <div>
            <Label>Reward Mode</Label>
            <div className="mt-1.5 grid grid-cols-1 gap-2">
              {REWARD_MODES.map((mode) => {
                const allowed = ALLOWED_REWARD_MODES[boardSize].includes(mode.id);
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => allowed && setRewardMode(mode.id)}
                    disabled={!allowed}
                    className={`text-left rounded-lg border px-3 py-2 transition-colors ${
                      !allowed
                        ? "border-border opacity-40 cursor-not-allowed"
                        : rewardMode === mode.id
                        ? "border-primary bg-primary/10"
                        : "border-border hover:border-foreground/30"
                    }`}
                  >
                    <p className="text-sm font-medium">{mode.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {allowed ? mode.description : "Not available for this board size."}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(hasSkin || isOlympus) && (
          <div>
            <Label>House edge</Label>
            <div className={`mt-1.5 grid gap-1.5 ${edgeOptions.length === 3 ? "grid-cols-3" : edgeOptions.length === 5 ? "grid-cols-5" : "grid-cols-6"}`}>
              {edgeOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setHouseEdge(option)}
                  className={`rounded-lg border py-1.5 text-sm font-medium transition-colors ${
                    houseEdge === option
                      ? "border-primary bg-primary/10"
                      : "border-border hover:border-foreground/30"
                  }`}
                >
                  {Math.round(option * 100)}%
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Only changes the payout multiplier for a win — never how often players win.
            </p>
          </div>
        )}

        {isOlympus && (
          <div>
            <Label>Free Spins</Label>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setFreeSpinsEnabled(false)}
                className={`rounded-lg border py-1.5 text-sm font-medium transition-colors ${
                  !freeSpinsEnabled ? "border-primary bg-primary/10" : "border-border hover:border-foreground/30"
                }`}
              >
                Disabled
              </button>
              <button
                type="button"
                onClick={() => setFreeSpinsEnabled(true)}
                className={`rounded-lg border py-1.5 text-sm font-medium transition-colors ${
                  freeSpinsEnabled ? "border-primary bg-primary/10" : "border-border hover:border-foreground/30"
                }`}
              >
                Enabled
              </button>
            </div>
            {/* Nothing else to set, unlike Tumble's: the batch is always 15
                spins and its price is derived from the player's stake so that
                it returns the same share of its cost as a normal spin returns
                of its bet. Letting an admin price it would break that. */}
            <p className="mt-1.5 text-xs text-muted-foreground">
              Players buy {OLYMPUS_FREE_SPINS_COUNT} spins for{" "}
              {OLYMPUS_FREE_SPINS_COST_MULTIPLIER}x their stake. One multiplier builds
              across the whole batch. The price carries the same house edge as a normal spin, so
              this changes what players can do — not the odds.
            </p>
          </div>
        )}

        {isTumble && (
          <div>
            <Label>Free Spins</Label>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setFreeSpinsEnabled(false)}
                className={`rounded-lg border py-1.5 text-sm font-medium transition-colors ${
                  !freeSpinsEnabled ? "border-primary bg-primary/10" : "border-border hover:border-foreground/30"
                }`}
              >
                Disabled
              </button>
              <button
                type="button"
                onClick={() => setFreeSpinsEnabled(true)}
                className={`rounded-lg border py-1.5 text-sm font-medium transition-colors ${
                  freeSpinsEnabled ? "border-primary bg-primary/10" : "border-border hover:border-foreground/30"
                }`}
              >
                Enabled
              </button>
            </div>

            {freeSpinsEnabled && (
              <div className="mt-2 space-y-2">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="game-settings-fs-min-cost">Free spins min cost</Label>
                    <Input
                      id="game-settings-fs-min-cost"
                      type="number"
                      min={FREE_SPINS_MIN_COST_FLOOR}
                      max={FREE_SPINS_MAX_COST_CEILING}
                      step="any"
                      value={freeSpinsMinCostText}
                      onChange={(e) => setFreeSpinsMinCostText(e.target.value)}
                      className="mt-1.5"
                    />
                  </div>
                  <div>
                    <Label htmlFor="game-settings-fs-max-cost">Free spins max cost</Label>
                    <Input
                      id="game-settings-fs-max-cost"
                      type="number"
                      min={FREE_SPINS_MIN_COST_FLOOR}
                      max={FREE_SPINS_MAX_COST_CEILING}
                      step="any"
                      value={freeSpinsMaxCostText}
                      onChange={(e) => setFreeSpinsMaxCostText(e.target.value)}
                      className="mt-1.5"
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="game-settings-fs-count">Free spins per purchase</Label>
                  <Input
                    id="game-settings-fs-count"
                    type="number"
                    min={FREE_SPINS_SPINS_MIN}
                    max={FREE_SPINS_SPINS_MAX}
                    step="1"
                    value={freeSpinsCountText}
                    onChange={(e) => setFreeSpinsCountText(e.target.value)}
                    className="mt-1.5"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Players buy a batch at a total price in this range; the stake per spin is that price
                  divided by the spins per purchase.
                </p>
                {!freeSpinsValid && (
                  <p className="text-xs text-destructive">
                    Free spins min cost must be at least {FREE_SPINS_MIN_COST_FLOOR}, max cost can't exceed{" "}
                    {FREE_SPINS_MAX_COST_CEILING.toLocaleString()} and must be at least the min cost, and
                    spins per purchase must be a whole number between {FREE_SPINS_SPINS_MIN} and{" "}
                    {FREE_SPINS_SPINS_MAX}.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <HowToPlayEditor gameTypeId={gameTypeId} value={howToPlay} onChange={setHowToPlay} />

        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving || !canSave}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
      )}
    </div>
  );
}
