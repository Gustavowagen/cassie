import { Crown, X } from "lucide-react";
import { useLeaderboard } from "../../hooks/useLeaderboard";
import { formatLeaderboardValue, leaderboardCaption } from "../../lib/leaderboard";
import { cn } from "../../lib/utils";
import type { LeaderboardRow, LeaderboardSettings } from "../../types";
import { WinAvatar } from "./RecentWins";

const MEDAL: Record<number, string> = {
  1: "bg-amber-400/20 text-amber-300",
  2: "bg-slate-300/15 text-slate-200",
  3: "bg-orange-500/20 text-orange-300",
};

// Modal body for the lobby's Leaderboard card. The ranking comes from
// get_leaderboard (migration 066), which applies the owner's settings; the
// config here only labels it.
export function Leaderboard({
  casinoId,
  config,
  onClose,
}: {
  casinoId: string;
  config: LeaderboardSettings;
  onClose: () => void;
}) {
  const { rows, loading, error } = useLeaderboard(casinoId, true);
  // The RPC appends the viewer's own row after the top list when they are
  // outside it; split it off so it can sit under a divider.
  const top = rows.slice(0, config.size);
  const mine = rows.slice(config.size).find((r) => r.is_me);

  return (
    <div className="flex flex-col bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold">{config.title}</h2>
          <p className="truncate text-xs text-muted-foreground">{leaderboardCaption(config)}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-[min(70vh,640px)] overflow-y-auto p-3 sm:p-4">
        {loading && rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
        ) : error ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{error}</p>
        ) : top.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Crown className="h-6 w-6 text-amber-400/70" />
            <p className="text-sm text-muted-foreground">No one on the board yet. Play a game to claim the top spot.</p>
          </div>
        ) : (
          <ol className="space-y-1.5">
            {top.map((r) => (
              <RankRow key={`${r.rank}-${r.username}`} row={r} config={config} />
            ))}
            {mine && (
              <>
                <li aria-hidden className="py-1 text-center text-xs text-muted-foreground">⋯</li>
                <RankRow row={mine} config={config} />
              </>
            )}
          </ol>
        )}
      </div>
    </div>
  );
}

function RankRow({ row, config }: { row: LeaderboardRow; config: LeaderboardSettings }) {
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2.5",
        row.is_me && "border-primary/40 bg-primary/10"
      )}
    >
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tabular-nums",
          MEDAL[row.rank] ?? "text-muted-foreground"
        )}
      >
        {row.rank}
      </span>
      <WinAvatar username={row.username} avatarUrl={row.avatar_url} />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">
        {row.username}
        {row.is_me && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
      </span>
      <span
        className={cn(
          "shrink-0 text-sm font-bold tabular-nums",
          row.value < 0 ? "text-rose-300" : config.metric === "win_count" ? "text-slate-200" : "text-emerald-300"
        )}
      >
        {formatLeaderboardValue(config.metric, row.value)}
      </span>
    </li>
  );
}
