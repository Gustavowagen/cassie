import { useState } from "react";
import type { ReactNode } from "react";
import { Crown, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../../lib/utils";
import { TrophyArt, WheelArt } from "./LobbyArt";
import { ACCENT_CTA, GLASS, SWIPE_ROW } from "./styles";
import { useDailySpin } from "../../hooks/useDailySpin";
import { DailySpinWheel } from "../DailySpinWheel";
import { Modal } from "../ui/modal";
import { useCasinoStore } from "../../stores/casinoStore";
import { leaderboardSubtitle, resolveLeaderboard } from "../../lib/leaderboard";
import { Leaderboard } from "./Leaderboard";
import type { Casino, DailySpinResult } from "../../types";

const BUTTON = "mt-auto flex h-[30px] items-center rounded-lg px-3.5 text-xs font-bold transition-opacity hover:opacity-90 disabled:opacity-50 xl:h-[34px] xl:rounded-[9px] xl:px-4 xl:text-[13px]";

// Daily spin is live and owner-configured (Settings -> Special Features); it
// hides itself entirely when the owner has it switched off. The Leaderboard
// card works the same way (specialFeatures.leaderboard) and opens the ranking.
export function PromoCards({
  casino,
  lastSpinAt,
}: {
  casino: Casino;
  lastSpinAt: string | null | undefined;
}) {
  const { config, available, readyIn, spinning, spin } = useDailySpin(casino, lastSpinAt);
  const [open, setOpen] = useState(false);
  const leaderboard = resolveLeaderboard(casino.settings?.specialFeatures?.leaderboard);
  const [ranksOpen, setRanksOpen] = useState(false);
  // Tracks the wheel's own 4s animation (distinct from `spinning`, which is
  // just the in-flight network request) so the modal can refuse to be
  // dismissed while a result has already been credited server-side but not
  // yet shown — see Modal's `dismissible` below.
  const [wheelAnimating, setWheelAnimating] = useState(false);
  const { membership, setMembership } = useCasinoStore();

  // The server is authoritative on the credited balance. Today the header
  // normally picks it up via the casino_members realtime subscription in
  // useBalance, but that path can be down; applying it here directly the
  // instant the wheel commits its reveal means a win still reaches the
  // header even without realtime. Fired from the SAME moment DailySpinWheel
  // reveals `landed`, so this can never leak the result ahead of the spin
  // stopping.
  function handleLanded(result: DailySpinResult) {
    if (!membership) return;
    setMembership({ ...membership, balance: result.balance });
  }

  if (!config.enabled && !leaderboard.enabled) return null;

  // With only one card switched on there is nothing to swipe or pair it with,
  // so centre it instead of leaving it pinned to the left edge. At xl it keeps
  // the width it would have as one half of the two-up grid.
  const single = config.enabled !== leaderboard.enabled;

  return (
    <>
      <div
        className={cn(
          SWIPE_ROW,
          "gap-2.5 md:mx-0 md:px-0",
          single ? "justify-center" : "xl:grid xl:grid-cols-2 xl:gap-4 xl:overflow-visible",
        )}
      >
        {config.enabled && (
          <PromoCard
            title={config.title}
            subtitle={config.subtitle}
            icon={Sparkles}
            glow="rgba(236,72,153,0.32)"
            single={single}
            action={
              <button
                type="button"
                disabled={!available}
                onClick={() => setOpen(true)}
                className={cn(ACCENT_CTA, BUTTON)}
              >
                {/* readyIn is null both once available and while the membership
                    row hasn't loaded yet (cooldown status unknown) — the label
                    must tell those apart, or an unavailable-but-no-countdown
                    button would render the nonsensical "Ready in null". */}
                {available ? "Spin now" : readyIn ? `Ready in ${readyIn}` : "Loading…"}
              </button>
            }
            art={<WheelArt className="-bottom-6 -right-3 h-[112px] w-[112px] -rotate-[14deg] xl:-bottom-[30px] xl:-right-3.5 xl:h-[150px] xl:w-[150px]" />}
          />
        )}
        {leaderboard.enabled && (
          <PromoCard
            title={leaderboard.title}
            subtitle={leaderboardSubtitle(leaderboard)}
            icon={Crown}
            glow="rgba(245,158,11,0.28)"
            single={single}
            action={
              <button
                type="button"
                onClick={() => setRanksOpen(true)}
                className={cn(GLASS, BUTTON, "text-slate-200 hover:bg-white/10")}
              >
                View ranks
              </button>
            }
            art={<TrophyArt className="-bottom-2 right-0 h-[100px] w-[100px] xl:-bottom-2.5 xl:h-[136px] xl:w-[136px]" />}
          />
        )}
      </div>

      {open && (
        <Modal onClose={() => setOpen(false)} size="md" dismissible={!wheelAnimating}>
          <DailySpinWheel
            config={config}
            spinning={spinning}
            readyIn={readyIn}
            onClose={() => setOpen(false)}
            onSpin={spin}
            onLanded={handleLanded}
            onAnimatingChange={setWheelAnimating}
          />
        </Modal>
      )}

      {ranksOpen && (
        <Modal onClose={() => setRanksOpen(false)} size="md">
          <Leaderboard casinoId={casino.id} config={leaderboard} onClose={() => setRanksOpen(false)} />
        </Modal>
      )}
    </>
  );
}

function PromoCard({
  title,
  subtitle,
  icon: Icon,
  glow,
  action,
  art,
  single,
}: {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  glow: string;
  action: ReactNode;
  art: ReactNode;
  single: boolean;
}) {
  return (
    <div
      className={cn(
        "relative flex h-[118px] w-[260px] shrink-0 snap-start flex-col items-start gap-1 overflow-hidden rounded-2xl border border-white/10 p-4 md:w-[280px] xl:h-[148px] xl:gap-1.5 xl:p-5",
        // Alone in a centred flex row, auto width would collapse to the text;
        // match the half-row width it has in the two-up grid instead.
        single ? "xl:w-[calc(50%-0.5rem)]" : "xl:w-auto",
      )}
      style={{
        background: `radial-gradient(circle at 84% 78%, ${glow}, transparent 55%), linear-gradient(135deg, rgba(255,255,255,0.07), rgba(255,255,255,0.02))`,
      }}
    >
      <div className="pointer-events-none absolute inset-0 drop-shadow-[0_10px_20px_rgba(0,0,0,0.45)] [&>svg]:absolute">{art}</div>
      <span className="relative text-base font-extrabold tracking-tight xl:text-lg">{title}</span>
      <span className="relative flex max-w-[62%] items-center gap-1.5 text-[11px] text-muted-foreground xl:text-xs">
        <Icon className="h-3 w-3 shrink-0 xl:h-[13px] xl:w-[13px]" />
        {subtitle}
      </span>
      <div className="relative mt-auto">{action}</div>
    </div>
  );
}
