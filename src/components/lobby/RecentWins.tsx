import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Trophy } from "lucide-react";
import { GAME_ART } from "../../lib/gameArt";
import { formatWinDate, resolveRecentWins } from "../../lib/recentWins";
import { avatarGradient, avatarPresetKeyFromUrl, cn, findAvatarPreset, initialsOf } from "../../lib/utils";
import { useRecentWins } from "../../hooks/useRecentWins";
import type { Casino } from "../../types";
import { ChipIcon } from "./LobbyArt";
import { GLASS, SWIPE_ROW } from "./styles";

// Top edge tint per game, so the strip reads as a mix at a glance.
const WIN_TINT: Record<string, string> = {
  tumble: "#22d3ee",
  blackjack: "#34d399",
  slots: "#a78bfa",
  mines: "#4ade80",
  roulette: "#f87171",
  plinko: "#60a5fa",
  dice: "#3b82f6",
  tug_of_war: "#fb923c",
  olympus: "#facc15",
};

// Same rendering as the top bar's profile button: a preset's emoji on its
// gradient, else initials on a name-derived gradient.
export function WinAvatar({ username, avatarUrl }: { username: string; avatarUrl: string | null }) {
  const presetKey = avatarPresetKeyFromUrl(avatarUrl);
  const preset = presetKey ? findAvatarPreset(presetKey) : undefined;
  return (
    <span
      className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)] sm:h-[30px] sm:w-[30px]"
      style={{ background: preset?.gradient ?? avatarGradient(username) }}
    >
      {preset ? preset.emoji : initialsOf(username)}
    </span>
  );
}

function formatWinAmount(amount: number): string {
  return amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// The biggest wins of the last month, one per player, largest first (from
// get_recent_wins, migration 065). The owner turns the strip
// on/off, sets a minimum win and chooses whether to show dates under
// Settings → Special Features; the minimum is enforced by the RPC.
export function RecentWins({ casino }: { casino: Casino }) {
  const config = resolveRecentWins(casino.settings?.specialFeatures?.recentWins);
  const { wins, loading } = useRecentWins(
    casino.id,
    config.enabled,
    `${config.minAmount}|${config.enabled}`
  );
  const rowRef = useRef<HTMLDivElement>(null);
  // The arrows only make sense when the cards overflow the row. On a wide
  // screen a handful of wins fits without scrolling, so they'd do nothing.
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) {
      setOverflows(false);
      return;
    }
    const measure = () => setOverflows(row.scrollWidth > row.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [wins]);

  if (!config.enabled) return null;

  function scrollRow(dir: -1 | 1) {
    const row = rowRef.current;
    if (row) row.scrollBy({ left: dir * row.clientWidth * 0.9, behavior: "smooth" });
  }

  return (
    <section className="space-y-2.5 md:space-y-3">
      <div className="flex items-center gap-2.5">
        <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-rose-500/[0.18] text-rose-400">
          <Trophy className="h-3.5 w-3.5" />
        </span>
        <h2 className="text-[15px] font-bold">Biggest wins</h2>
        <span className="text-[11px] text-slate-500">Last 30 days</span>
        <span className="flex items-center gap-1.5 rounded-full bg-emerald-400/[0.12] px-2 py-0.5 text-[10px] font-extrabold tracking-[0.08em] text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          LIVE
        </span>
        {overflows && (
          <div className="ml-auto hidden gap-1.5 md:flex">
            <button
              type="button"
              aria-label="Previous"
              onClick={() => scrollRow(-1)}
              className={cn(GLASS, "flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10")}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next"
              onClick={() => scrollRow(1)}
              className={cn(GLASS, "flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10")}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {wins.length === 0 ? (
        <div className={cn(GLASS, "rounded-2xl px-4 py-5 text-center text-[13px] text-muted-foreground")}>
          {loading ? "Loading wins…" : "No wins in the last 30 days. Be the first!"}
        </div>
      ) : (
        <div ref={rowRef} className={cn(SWIPE_ROW, "gap-2 md:mx-0 md:px-0 xl:gap-2.5")}>
          {wins.map((win) => (
            <div
              key={win.id}
              className="relative flex w-[118px] shrink-0 snap-start flex-col items-center gap-1.5 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.075] to-white/[0.025] px-2 pb-3 pt-[15px] sm:w-[136px] xl:w-[calc((100%-6*0.625rem)/7)]"
            >
              <span
                className="absolute left-1/2 top-0 h-[3px] w-10 -translate-x-1/2 rounded-b-[3px] sm:w-11"
                style={{ background: WIN_TINT[win.game_type_id] ?? "#a78bfa" }}
              />
              <span className="flex max-w-full items-center gap-1.5 text-[13px] font-extrabold text-emerald-300 sm:text-sm">
                <ChipIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">+{formatWinAmount(win.amount)}</span>
              </span>
              <WinAvatar username={win.username} avatarUrl={win.avatar_url} />
              <span className="max-w-full truncate text-[11px] text-muted-foreground">@{win.username} won in</span>
              <span className="flex max-w-full items-center gap-1.5 text-xs font-bold">
                {GAME_ART[win.game_type_id] && (
                  <img src={GAME_ART[win.game_type_id]} alt="" className="h-4 w-4 shrink-0 rounded sm:h-[18px] sm:w-[18px] sm:rounded-[5px]" />
                )}
                <span className="truncate">{win.game_name}</span>
              </span>
              {config.showDate && (
                <span className="text-[10px] tabular-nums text-slate-500">{formatWinDate(win.created_at)}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
