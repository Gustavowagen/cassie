import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { BackdropToggleButton } from "../ui/BackdropToggleButton";
import { GameInfoButton } from "../ui/GameInfoButton";
import { GameInfoPanel } from "../ui/GameInfoPanel";
import { GAME_INFO } from "../../lib/gameInfo";
import { cn, formatChips } from "../../lib/utils";
import { useTugOfWar } from "../../hooks/useTugOfWar";
import { playTone, playWinChime } from "../../lib/sound";
import { KO, PULLS, offeredMultiplier, payoutFor, type Side, type TugState } from "../../lib/tugOfWar";

interface Props {
  casinoId: string;
  gameId: string;
  balance: number;
  minBet: number;
  maxBet: number;
  onExit: () => void;
}

// Rope travel per pull, in scene units (the SVG viewBox is 1000 wide).
const STEP = 68;
// How long one pull's heave + rope slide takes; the round's payout is held
// back until it has played out so the balance never runs ahead of the rope.
const PULL_MS = 650;
const SETTLE_WIN_MS = 1700;
const SETTLE_LOSS_MS = 1100;

const SIDE_LABEL: Record<Side, string> = { red: "Red", blue: "Blue" };

function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// Deterministic chip burst for a win, fanned out like Mines' GEM_PARTICLES.
const CHIP_PARTICLES = Array.from({ length: 14 }, (_, i) => ({
  angle: (i - 6.5) * 14,
  dist: 90 + (i % 3) * 50,
  delay: (i % 5) * 40,
  spin: i % 2 === 0 ? 260 : -260,
  color: ["#34d399", "#fbbf24", "#a78bfa", "#f87171", "#60a5fa"][i % 5],
}));

export function TugOfWar({ casinoId, gameId, balance: initialBalance, minBet, maxBet, onExit }: Props) {
  const { state, loading, error: reqError, resume, start, stake, pull, reset } = useTugOfWar(casinoId, gameId);
  const [localBalance, setLocalBalance] = useState(initialBalance);
  const [betText, setBetText] = useState(String(minBet));
  const [formError, setFormError] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [heaving, setHeaving] = useState<Side | null>(null);
  const [fallen, setFallen] = useState<Side | null>(null);
  const [settling, setSettling] = useState(false);
  const [win, setWin] = useState<{ id: number; amount: number } | null>(null);
  const [resumed, setResumed] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    let alive = true;
    resume()
      .then((res) => alive && setLocalBalance(res.balance))
      .catch(() => {})
      .finally(() => alive && setResumed(true));
    const pending = timers.current;
    return () => {
      alive = false;
      pending.forEach(clearTimeout);
    };
    // Once, on open: picks up a round left unfinished last time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const later = (ms: number) =>
    new Promise<void>((resolve) => {
      timers.current.push(window.setTimeout(resolve, ms));
    });

  const live = state?.status === "active";
  const busy = loading || settling || !resumed;
  const bet = Math.max(0, parseFloat(betText) || 0);
  const betValid = bet >= minBet && bet <= maxBet && bet <= localBalance;

  const pullsLeft = PULLS - (state?.done ?? 0);
  const pos = state?.pos ?? 0;
  const opening: TugState["odds"] = {
    red: { chance: 0.5, multiplier: offeredMultiplier("red", PULLS, 0) },
    blue: { chance: 0.5, multiplier: offeredMultiplier("blue", PULLS, 0) },
  };
  // The bar follows the round to its end; the buttons, once it's over, already
  // quote the next round's opening odds.
  const odds = state?.odds ?? opening;
  const quote = live ? odds : opening;

  function adjustBet(mult: number) {
    setBetText(String(roundMoney(Math.min(maxBet, Math.max(minBet, bet * mult)))));
  }

  async function handleBack(side: Side) {
    if (busy || !betValid || !quote[side].multiplier) return;
    setFormError(null);
    try {
      const res = live ? await stake(side, bet) : await start(side, bet);
      setLocalBalance(res.balance);
      playTone({ freq: 520, duration: 0.07, volume: 0.05, type: "triangle" });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Stake failed");
    }
  }

  async function handlePull() {
    if (busy || !live) return;
    setFormError(null);
    let res: TugState;
    try {
      res = await pull();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Pull failed");
      return;
    }
    const puller = res.history[res.history.length - 1];
    setHeaving(puller);
    playTone({ freq: puller === "red" ? 220 : 260, freqEnd: 140, duration: 0.18, volume: 0.06, type: "sawtooth" });

    if (res.status !== "complete") {
      await later(PULL_MS);
      setHeaving(null);
      return;
    }

    // Final pull: let the rope land before paying out or showing anything.
    setSettling(true);
    await later(PULL_MS);
    setHeaving(res.winner);
    setFallen(res.winner === "red" ? "blue" : "red");
    setLocalBalance(res.balance);
    const payout = res.payout ?? 0;
    if (payout > 0) {
      playWinChime();
      setWin({ id: Date.now(), amount: payout });
    }
    // On a loss nothing is shown: the scene just settles back to neutral.
    await later(payout > 0 ? SETTLE_WIN_MS : SETTLE_LOSS_MS);
    setHeaving(null);
    setFallen(null);
    setWin(null);
    reset();
    setSettling(false);
  }

  const ifRed = state ? payoutFor(state.stakes, "red") : 0;
  const ifBlue = state ? payoutFor(state.stakes, "blue") : 0;

  return (
    <div
      className="relative bg-card overflow-hidden flex flex-col w-full h-screen h-[var(--app-vvh,100dvh)]"
    >
      <TugStyles />
      <div className="flex items-center justify-between px-4 py-2 sm:px-5 sm:py-3 border-b border-border shrink-0">
        <div>
          <p className="font-bold text-base">Tug of War</p>
          <p className="text-xs text-muted-foreground">Balance: {formatChips(localBalance)} chips</p>
        </div>
        <div className="flex items-center gap-3">
          <BackdropToggleButton />
          <GameInfoButton active={showInfo} onClick={() => setShowInfo((v) => !v)} />
          <button
            type="button"
            onClick={onExit}
            className="flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-3.5 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-95"
          >
            <X className="h-4 w-4" />
            Exit
          </button>
        </div>
      </div>

      {win && (
        <div key={win.id} className="tw-win-overlay absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          {CHIP_PARTICLES.map((p, i) => (
            <span
              key={i}
              className="tw-chip"
              style={
                {
                  "--tw-rot": `${p.angle}deg`,
                  "--tw-dist": `-${p.dist}px`,
                  "--tw-spin": `${p.spin}deg`,
                  "--tw-color": p.color,
                  animationDelay: `${p.delay}ms`,
                } as CSSProperties
              }
            />
          ))}
          <p className="tw-win-text text-3xl sm:text-5xl font-black text-emerald-400 drop-shadow-[0_2px_8px_rgba(16,185,129,0.6)]">
            +{formatChips(win.amount)} chips
          </p>
        </div>
      )}

      {showInfo ? (
        <div className="flex-1 min-h-0 overflow-auto overscroll-contain">
          <GameInfoPanel info={GAME_INFO.tug_of_war} onBack={() => setShowInfo(false)} />
        </div>
      ) : (
        <div className="flex flex-col-reverse md:flex-row flex-1 min-h-0 overflow-auto overscroll-contain">
          {/* Controls */}
          <div className="flex flex-col gap-2 p-3 sm:gap-3 sm:p-4 md:w-80 shrink-0 border-t md:border-t-0 md:border-r border-border">
            <div>
              <label htmlFor="tw-bet" className="text-xs text-muted-foreground">
                Stake
              </label>
              <input
                id="tw-bet"
                type="number"
                min={0}
                value={betText}
                onChange={(e) => setBetText(e.target.value)}
                disabled={busy}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <div className="flex gap-2 mt-2">
                {[0.5, 2].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => adjustBet(m)}
                    disabled={busy}
                    className="flex-1 rounded-md border border-border py-1 text-xs font-semibold text-muted-foreground hover:text-foreground hover:border-foreground"
                  >
                    {m === 0.5 ? "½" : "2×"}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Min {formatChips(minBet)} · Max {formatChips(maxBet)} per stake
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(["red", "blue"] as const).map((side) => {
                const m = quote[side].multiplier;
                return (
                  <button
                    key={side}
                    type="button"
                    onClick={() => handleBack(side)}
                    disabled={busy || !betValid || !m}
                    className={cn(
                      "flex flex-col items-center gap-0.5 rounded-xl py-2.5 text-white transition active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100",
                      side === "red"
                        ? "bg-gradient-to-b from-red-500 to-red-800 hover:brightness-110"
                        : "bg-gradient-to-b from-blue-500 to-blue-800 hover:brightness-110",
                    )}
                  >
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em] opacity-90">
                      {live ? "Back" : "Start on"} {SIDE_LABEL[side]}
                    </span>
                    <span className="text-2xl font-black tabular-nums leading-none">{m ? `${m.toFixed(2)}×` : "—"}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handlePull}
              disabled={busy || !live}
              className="h-12 rounded-xl bg-primary text-primary-foreground text-lg font-black uppercase tracking-wider transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100"
            >
              {`Pull ${Math.min((state?.done ?? 0) + 1, PULLS)} / ${PULLS}`}
            </button>

            <p className="text-xs text-muted-foreground leading-relaxed">
              {live
                ? `${pullsLeft} pull${pullsLeft === 1 ? "" : "s"} left. Back either team again, or pull.`
                : "Pick a team to start. Between pulls you can back either team again — each stake keeps the odds it was placed at."}
            </p>

            {(formError || reqError) && <p className="text-xs text-destructive">{formError ?? reqError}</p>}

            <div className="border-t border-border pt-3 flex flex-col gap-2">
              <span className="text-xs text-muted-foreground">Your stakes</span>
              {state && state.stakes.length > 0 ? (
                <ul className="flex flex-col gap-1 max-h-32 overflow-y-auto pr-1">
                  {state.stakes.map((s, i) => (
                    <li key={i} className="grid grid-cols-[10px_1fr_auto] items-center gap-2 text-[13px] tabular-nums">
                      <span className={cn("h-2 w-2 rounded-full", s.side === "red" ? "bg-red-500" : "bg-blue-500")} />
                      <span>
                        {formatChips(s.amount)} on {SIDE_LABEL[s.side]}{" "}
                        <span className="text-[11px] text-muted-foreground">at pull {s.atPull}</span>
                      </span>
                      <b>{s.multiplier.toFixed(2)}×</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">No stakes yet.</p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-muted/40 px-2.5 py-1.5">
                  <span className="block text-[11px] text-muted-foreground">If Red wins</span>
                  <b className="text-sm text-red-400 tabular-nums">{formatChips(ifRed)}</b>
                </div>
                <div className="rounded-lg bg-muted/40 px-2.5 py-1.5">
                  <span className="block text-[11px] text-muted-foreground">If Blue wins</span>
                  <b className="text-sm text-blue-400 tabular-nums">{formatChips(ifBlue)}</b>
                </div>
              </div>
            </div>
          </div>

          {/* Scene */}
          <div className="tw-stage flex flex-1 flex-col justify-center gap-3 sm:gap-5 p-3 sm:p-6 min-w-0">
            <div className="mx-auto w-full max-w-[clamp(340px,64vw,1080px)] flex flex-col gap-1.5">
              <div className="flex justify-between text-sm sm:text-base font-extrabold uppercase tracking-wider">
                <span className="text-red-400">
                  Red <span className="text-foreground tabular-nums ml-1">{Math.round(odds.red.chance * 100)}%</span>
                </span>
                <span className="text-blue-400">
                  <span className="text-foreground tabular-nums mr-1">{Math.round(odds.blue.chance * 100)}%</span> Blue
                </span>
              </div>
              <div className="h-2 rounded-full bg-blue-500 overflow-hidden" aria-hidden="true">
                <div
                  className="h-full bg-red-500 transition-[width] duration-500 ease-out"
                  style={{ width: `${odds.red.chance * 100}%` }}
                />
              </div>
            </div>

            <TugScene pos={pos} heaving={heaving} fallen={fallen} pullCount={state?.done ?? 0} />

            <div className="flex flex-wrap items-center justify-center gap-1.5" aria-label="Pull history">
              <span className="text-xs text-muted-foreground mr-1.5">Pulls</span>
              {Array.from({ length: PULLS }, (_, i) => {
                const h = state?.history[i];
                const skipped = !h && state?.status === "complete";
                return (
                  <span
                    key={i}
                    className={cn(
                      "grid h-7 w-7 sm:h-8 sm:w-8 place-items-center rounded-lg text-xs font-bold",
                      h === "red" && "bg-red-500 text-white",
                      h === "blue" && "bg-blue-500 text-white",
                      !h && "border border-dashed border-border text-muted-foreground",
                      !h && live && i === state?.done && "border-solid border-primary text-foreground",
                      skipped && "opacity-30",
                    )}
                  >
                    {h ? h === "red" ? <ChevronLeft className="h-4 w-4" strokeWidth={3} /> : <ChevronRight className="h-4 w-4" strokeWidth={3} /> : i + 1}
                  </span>
                );
              })}
              {/* Says why the remaining pulls were skipped, in neutral terms —
                  it's round information, not win/loss feedback. */}
              {state?.status === "complete" && (state.knockout || state.clinched) && (
                <span className="tw-ended ml-1.5 rounded-md border border-border px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {state.knockout ? "Knockout" : "Clinched"}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ scene

const GROUND = 236;
const ROPE_Y = 157;
const CENTER = 500;
const TEAM_COLOR: Record<Side, { shirt: string; deep: string }> = {
  red: { shirt: "#ef4444", deep: "#7f1d1d" },
  blue: { shirt: "#3b82f6", deep: "#1e3a8a" },
};
const LIMB = "#e2e8f0";
const SKIN = "#f5d0b0";
// Foot positions of each team's three pullers, front (nearest the pit) first,
// with a slight size spread so the line doesn't look stamped out.
const LINEUP = [
  { x: 168, scale: 1.04 },
  { x: 122, scale: 0.95 },
  { x: 78, scale: 1 },
];

// Lean (radians from upright, away from the pit) for each pose.
const LEAN = { brace: 0.3, heave: 0.55, fall: -0.38 };

/** Eases a number toward `target` (easeOutBack, so pulls land with a jolt). */
function useTween(target: number, ms: number): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  const current = useRef(target);
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      current.current = target;
      setValue(target);
      return;
    }
    from.current = current.current;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const c = 1.6;
      const e = 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
      current.current = from.current + (target - from.current) * e;
      setValue(current.current);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function TugScene({
  pos,
  heaving,
  fallen,
  pullCount,
}: {
  pos: number;
  heaving: Side | null;
  fallen: Side | null;
  pullCount: number;
}) {
  // pos > 0 is toward Red (left), so the rope slides left.
  const ropeX = useTween(-pos * STEP, 560);
  const pose = (side: Side) => (fallen === side ? LEAN.fall : heaving === side ? LEAN.heave : LEAN.brace);
  const redLean = useTween(pose("red"), 320);
  const blueLean = useTween(pose("blue"), 320);
  // Both lines get dragged a little with the rope, so a long run reads as
  // one team gaining ground rather than the rope sliding through their hands.
  const drift = ropeX * 0.12;

  const ticks = [];
  for (let i = -KO; i <= KO; i++) {
    const x = CENTER - i * STEP;
    const color = i > 0 ? "#f87171" : i < 0 ? "#60a5fa" : "#f8fafc";
    const major = i === 0 || Math.abs(i) === KO;
    ticks.push(
      <g key={i}>
        <line x1={x} y1={GROUND} x2={x} y2={major ? 250 : 244} stroke={color} strokeOpacity={0.6} strokeWidth={2} />
        <text x={x} y={270} fill={color} fillOpacity={i === 0 ? 0.9 : 0.7} textAnchor="middle" fontSize={17} fontWeight={700}>
          {Math.abs(i)}
        </text>
      </g>,
    );
  }

  return (
    <svg
      viewBox="0 80 1000 220"
      className="tw-scene mx-auto block w-full max-w-[clamp(340px,64vw,1080px)] h-auto"
      role="img"
      aria-label={`Rope marker ${pos === 0 ? "in the centre" : `${Math.abs(pos)} step${Math.abs(pos) === 1 ? "" : "s"} toward ${pos > 0 ? "Red" : "Blue"}`}`}
    >
      <defs>
        <linearGradient id="tw-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e293b" stopOpacity="0" />
          <stop offset="1" stopColor="#1e293b" stopOpacity="0.55" />
        </linearGradient>
        <pattern id="tw-twist" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="14" height="14" fill="#c9a46a" />
          <rect width="5" height="14" fill="#8a6a3c" />
        </pattern>
      </defs>

      <rect x="0" y="80" width="1000" height={GROUND - 80} fill="url(#tw-sky)" />
      <rect x="0" y={GROUND} width={CENTER - KO * STEP} height="64" fill="#ef4444" fillOpacity="0.13" />
      <rect x={CENTER + KO * STEP} y={GROUND} width={CENTER - KO * STEP} height="64" fill="#3b82f6" fillOpacity="0.13" />
      <rect x={CENTER - KO * STEP} y={GROUND} width={KO * STEP * 2} height="64" fill="#14231d" />
      <ellipse cx={CENTER} cy={GROUND + 8} rx="120" ry="14" fill="#3b2a1c" />
      <ellipse cx={CENTER} cy={GROUND + 6} rx="92" ry="8" fill="#4a3424" />
      <line x1="0" y1={GROUND} x2="1000" y2={GROUND} stroke="#334155" strokeWidth="2" />
      {ticks}
      <text x="80" y="290" fill="#f87171" textAnchor="middle" fontSize="15" fontWeight={800} letterSpacing="2">
        RED KO
      </text>
      <text x="920" y="290" fill="#60a5fa" textAnchor="middle" fontSize="15" fontWeight={800} letterSpacing="2">
        BLUE KO
      </text>
      <line x1={CENTER} y1={210} x2={CENTER} y2={GROUND} stroke="#f8fafc" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 4" />

      <g key={pullCount} className={pullCount > 0 ? "tw-tension" : undefined}>
        <g transform={`translate(${ropeX} 0)`}>
          <rect x="-600" y={ROPE_Y - 5.5} width="2200" height="11" rx="5.5" fill="url(#tw-twist)" />
          <rect x="-600" y={ROPE_Y - 5.5} width="2200" height="11" rx="5.5" fill="none" stroke="#5c4526" strokeWidth="1" />
          <g transform={`translate(${CENTER} ${ROPE_Y})`}>
            <rect x="-5" y="-12" width="10" height="24" rx="2" fill="#f8fafc" />
            <path d="M0 10 L0 52" stroke="#f8fafc" strokeWidth="2.5" />
            <path d="M0 50 l-9 -14 h18 z" fill="#f8fafc" />
          </g>
        </g>
      </g>

      {(["red", "blue"] as const).map((side) => {
        const d = side === "red" ? -1 : 1;
        const lean = side === "red" ? redLean : blueLean;
        const shift = drift + (fallen === side ? -d * 18 : 0);
        return (
          <g key={side} transform={`translate(${shift} 0)`}>
            {LINEUP.map((f, i) => (
              <Puller
                key={i}
                x={side === "red" ? f.x : 1000 - f.x}
                d={d}
                lean={lean + (i - 1) * 0.04}
                scale={f.scale}
                colors={TEAM_COLOR[side]}
                straining={heaving === side}
              />
            ))}
            {heaving === side && (
              <g key={pullCount} className="tw-dust">
                {LINEUP.map((f, i) => {
                  const fx = side === "red" ? f.x : 1000 - f.x;
                  return (
                    <g key={i}>
                      <circle cx={fx - d * 16} cy={GROUND - 3} r="5" fill="#a8a29e" />
                      <circle cx={fx - d * 24} cy={GROUND - 6} r="3.5" fill="#a8a29e" />
                    </g>
                  );
                })}
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * One rope-puller, built from joints rather than drawn as a fixed shape, so
 * any lean keeps both feet on the ground and both hands on the rope.
 * `d` is the direction away from the pit (-1 for Red, +1 for Blue).
 */
function Puller({
  x,
  d,
  lean,
  scale: s,
  colors,
  straining,
}: {
  x: number;
  d: number;
  lean: number;
  scale: number;
  colors: { shirt: string; deep: string };
  straining: boolean;
}) {
  const sin = Math.sin(lean);
  const cos = Math.cos(lean);
  const frontFoot = { x: x - d * 17 * s, y: GROUND };
  const backFoot = { x: x + d * 9 * s, y: GROUND };
  const hip = { x: x + d * sin * 20 * s, y: GROUND - 44 * s };
  const kneeFront = { x: (hip.x + frontFoot.x) / 2 - d * 7 * s, y: (hip.y + frontFoot.y) / 2 - 3 * s };
  const kneeBack = { x: (hip.x + backFoot.x) / 2 - d * 3 * s, y: (hip.y + backFoot.y) / 2 };
  const shoulder = { x: hip.x + d * sin * 42 * s, y: hip.y - cos * 42 * s };
  const head = { x: shoulder.x + d * sin * 16 * s, y: shoulder.y - cos * 16 * s };

  // Hands sit on the rope wherever the shoulders end up.
  const reach = 38 * s;
  const dy = ROPE_Y - shoulder.y;
  const dx = Math.sqrt(Math.max(reach * reach - dy * dy, 120));
  const handFront = { x: shoulder.x - d * dx, y: ROPE_Y };
  const handBack = { x: handFront.x + d * 13 * s, y: ROPE_Y };
  const elbowFront = { x: (shoulder.x + handFront.x) / 2, y: (shoulder.y + handFront.y) / 2 + 7 * s };
  const elbowBack = { x: (shoulder.x + handBack.x) / 2 + d * 2 * s, y: (shoulder.y + handBack.y) / 2 + 9 * s };

  const r = 10 * s;
  // Headband across the brow, perpendicular to the spine, with tails flying
  // out behind — flatter when the puller is really heaving.
  const bandY = -3 * s;
  const tail = { x: head.x + d * 18 * s, y: head.y + bandY + (straining ? 2 : 9) * s };

  const p = (a: { x: number; y: number }) => `${a.x.toFixed(1)} ${a.y.toFixed(1)}`;
  const lerp = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });

  return (
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      {/* back arm + leg first, so the front limbs overlap them */}
      <path d={`M${p(shoulder)} L${p(elbowBack)} L${p(handBack)}`} stroke={LIMB} strokeOpacity={0.75} strokeWidth={5 * s} />
      <path d={`M${p(hip)} L${p(kneeBack)} L${p(backFoot)}`} stroke={LIMB} strokeOpacity={0.75} strokeWidth={6 * s} />
      <path d={`M${p(backFoot)} l${d * 8 * s} 0`} stroke={colors.deep} strokeWidth={6 * s} />

      <path d={`M${p(hip)} L${p(kneeFront)} L${p(frontFoot)}`} stroke={LIMB} strokeWidth={6 * s} />
      <path d={`M${p(frontFoot)} l${-d * 9 * s} 0`} stroke={colors.deep} strokeWidth={6 * s} />

      {/* shorts over the top of each thigh, then the jersey */}
      <path
        d={`M${p(lerp(hip, kneeBack, 0.4))} L${p(hip)} L${p(lerp(hip, kneeFront, 0.4))}`}
        stroke={colors.deep}
        strokeWidth={9 * s}
      />
      <path d={`M${p(hip)} L${p(shoulder)}`} stroke={colors.shirt} strokeWidth={14 * s} />

      {/* head + headband */}
      <circle cx={head.x} cy={head.y} r={r} fill={SKIN} />
      <g transform={`rotate(${(d * lean * 180) / Math.PI} ${head.x} ${head.y})`}>
        <rect x={head.x - r} y={head.y + bandY - 2.5 * s} width={r * 2} height={5 * s} rx={2 * s} fill={colors.shirt} stroke="none" />
      </g>
      <path
        d={`M${head.x + d * r * 0.8} ${head.y + bandY} Q${(head.x + tail.x) / 2} ${head.y + bandY - 3 * s} ${tail.x} ${tail.y}`}
        stroke={colors.shirt}
        strokeWidth={3 * s}
      />
      {straining && (
        <g stroke="#e2e8f0" strokeOpacity={0.7} strokeWidth={2}>
          <path d={`M${head.x - d * 4 * s} ${head.y - r - 6 * s} l${-d * 3 * s} ${-6 * s}`} />
          <path d={`M${head.x + d * 6 * s} ${head.y - r - 4 * s} l${d * 2 * s} ${-7 * s}`} />
        </g>
      )}

      {/* front arm on top of the rope, fists gripping it */}
      <path d={`M${p(shoulder)} L${p(elbowFront)} L${p(handFront)}`} stroke={LIMB} strokeWidth={5 * s} />
      <circle cx={handFront.x} cy={handFront.y} r={4.2 * s} fill={SKIN} />
      <circle cx={handBack.x} cy={handBack.y} r={4.2 * s} fill={SKIN} />
    </g>
  );
}

function TugStyles() {
  return (
    <style>{`
      .tw-stage {
        background: radial-gradient(120% 70% at 50% 0%, rgba(51, 65, 85, 0.35), transparent 70%);
      }
      .tw-scene { max-height: clamp(180px, 52vh, 500px); }

      .tw-ended { animation: twEnded 300ms ease-out both; }
      @keyframes twEnded {
        from { opacity: 0; transform: translateX(-6px); }
        to { opacity: 1; transform: translateX(0); }
      }

      .tw-tension { animation: twTension 480ms ease; }
      @keyframes twTension {
        0%, 100% { transform: translateY(0); }
        25% { transform: translateY(-3px); }
        50% { transform: translateY(2px); }
        75% { transform: translateY(-1px); }
      }

      .tw-dust { animation: twDust 600ms ease-out both; }
      @keyframes twDust {
        0% { opacity: 0.7; transform: translateY(0); }
        100% { opacity: 0; transform: translateY(-10px); }
      }

      .tw-win-overlay { animation: twOverlayFade 1600ms ease-out both; }
      @keyframes twOverlayFade {
        0%, 75% { opacity: 1; }
        100% { opacity: 0; }
      }
      .tw-win-text { animation: twWinPop 1600ms cubic-bezier(0.16, 1, 0.3, 1) both; }
      @keyframes twWinPop {
        0% { opacity: 0; transform: scale(0.5) translateY(16px); }
        18% { opacity: 1; transform: scale(1.12) translateY(0); }
        30% { transform: scale(1); }
        100% { opacity: 1; transform: scale(1); }
      }
      .tw-chip {
        position: absolute; top: 50%; left: 50%;
        width: 18px; height: 18px; border-radius: 9999px;
        background: var(--tw-color);
        border: 3px dashed rgba(255, 255, 255, 0.85);
        animation: twChipFly 900ms cubic-bezier(0.2, 0.7, 0.3, 1) both;
      }
      @keyframes twChipFly {
        0% { opacity: 1; transform: translate(-50%, -50%) rotate(var(--tw-rot)) translateY(0) rotate(0deg) scale(0.6); }
        100% { opacity: 0; transform: translate(-50%, -50%) rotate(var(--tw-rot)) translateY(var(--tw-dist)) rotate(var(--tw-spin)) scale(1.1); }
      }

      @media (prefers-reduced-motion: reduce) {
        .tw-chip, .tw-dust { display: none; }
        .tw-tension, .tw-win-overlay, .tw-win-text, .tw-ended { animation: none; }
      }
    `}</style>
  );
}
