import { useEffect, useState } from "react";
import { BookOpen, Check, Cherry, Copy, House, Info, UserPlus, Users, X, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCasino } from "../../hooks/useCasino";
import type { LobbyFilter } from "../../lib/lobby";
import { cn } from "../../lib/utils";
import { Modal } from "../ui/modal";
import { ACCENT_SOFT, ACCENT_SOLID, ACCENT_TEXT, GLASS } from "./styles";

interface Props {
  casinoId: string;
  filter: LobbyFilter;
  onFilter: (filter: LobbyFilter) => void;
  counts: Record<LobbyFilter, number>;
  joinCode: string;
  codeCopied: boolean;
  onCopyCode: () => void;
  rules: string | null;
  onOpenClubInfo: () => void;
  className?: string;
}

const FILTERS: { id: LobbyFilter; label: string; icon: LucideIcon }[] = [
  { id: "all", label: "Lobby", icon: House },
  { id: "slots", label: "Slots", icon: Cherry },
  { id: "instant", label: "Instant", icon: Zap },
];

const ROW = "flex h-10 items-center gap-3 rounded-xl px-2.5 text-sm font-semibold transition-colors";
const ROW_ICON = "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg";
const FOOT_ROW = "flex h-9 items-center gap-3 rounded-xl px-2.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground";

// Desktop-only category rail. Sticky, and sized to its own content so the
// whole sidebar is always visible without an internal scrollbar.
export function LobbySidebar({ casinoId, filter, onFilter, counts, joinCode, codeCopied, onCopyCode, rules, onOpenClubInfo, className }: Props) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const [weeklyPlayers, setWeeklyPlayers] = useState<number | null>(null);
  const { getWeeklyPlayerCount } = useCasino();

  useEffect(() => {
    let cancelled = false;
    getWeeklyPlayerCount(casinoId)
      .then((n) => {
        if (!cancelled) setWeeklyPlayers(n);
      })
      .catch(() => {
        // Best-effort — the row just stays hidden.
      });
    return () => {
      cancelled = true;
    };
  }, [casinoId]);

  return (
    <aside
      className={cn(
        GLASS,
        "w-[232px] shrink-0 flex-col gap-3.5 rounded-2xl p-2.5 lg:sticky lg:top-6",
        className,
      )}
    >
      <nav className="flex flex-col gap-0.5">
        {FILTERS.map(({ id, label, icon: Icon }) => {
          const active = filter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onFilter(id)}
              aria-pressed={active}
              className={cn(ROW, active ? cn(ACCENT_SOFT, "text-foreground") : "text-slate-300 hover:bg-white/5")}
            >
              <span className={cn(ROW_ICON, active ? ACCENT_SOLID : cn(ACCENT_SOFT, ACCENT_TEXT))}>
                <Icon className="h-4 w-4" />
              </span>
              {label}
              <span className={cn("ml-auto text-xs font-medium", active ? "text-slate-300" : "text-slate-500")}>
                {counts[id]}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="mx-1.5 h-px shrink-0 bg-white/[0.08]" />

      {/* Hidden if the count fails to load. */}
      {weeklyPlayers !== null && (
        <div className="flex items-center gap-2 px-2 py-0.5">
          <Users className={cn(ACCENT_TEXT, "h-4 w-4 shrink-0")} />
          <span className="text-[13px] font-bold">Players this week</span>
          <span className="ml-auto text-sm font-bold">{weeklyPlayers}</span>
        </div>
      )}

      <div className="flex shrink-0 flex-col gap-2.5 rounded-[14px] border border-white/[0.08] bg-[linear-gradient(160deg,rgb(var(--lobby-accent)/0.18),rgba(255,255,255,0.03))] p-3.5">
        <div className={cn(ACCENT_TEXT, "flex items-center gap-2")}>
          <UserPlus className="h-4 w-4" />
          <span className="text-sm font-bold text-foreground">Invite friends</span>
        </div>
        <p className="text-xs leading-[1.45] text-muted-foreground">
          Anyone with the code can join and gets the starting chips.
        </p>
        <div className="flex h-[38px] items-center justify-between rounded-[10px] border border-dashed border-white/[0.18] bg-black/25 pl-3 pr-[5px]">
          <span className="font-mono text-sm font-bold tracking-[0.12em]">{joinCode}</span>
          <button
            type="button"
            onClick={onCopyCode}
            aria-label="Copy join code"
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.08] text-slate-300 transition-colors hover:bg-white/15 hover:text-foreground"
          >
            {codeCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      <div className="flex shrink-0 flex-col gap-0.5">
        <button type="button" onClick={() => setRulesOpen(true)} className={FOOT_ROW}>
          <BookOpen className="h-4 w-4" />
          House rules
        </button>
        <button type="button" onClick={onOpenClubInfo} className={FOOT_ROW}>
          <Info className="h-4 w-4" />
          Club info
        </button>
      </div>

      {rulesOpen && (
        <Modal onClose={() => setRulesOpen(false)} size="md">
          <div className="flex flex-col max-h-full">
            <div className="flex items-center justify-between p-5 border-b border-white/10 shrink-0">
              <p className="font-semibold text-base">House Rules</p>
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                className="text-muted-foreground hover:text-foreground transition-colors rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto min-h-0">
              {rules ? (
                <p className="text-sm whitespace-pre-wrap leading-relaxed">{rules}</p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  This casino hasn't posted house rules yet.
                </p>
              )}
            </div>
          </div>
        </Modal>
      )}
    </aside>
  );
}
