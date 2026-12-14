import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Info, Play, Sparkles, X } from "lucide-react";
import { cn } from "../../lib/utils";
import type { ResolvedBanner } from "../../lib/lobbyBanners";
import { applyHowToPlay, defaultGameInfo } from "../../lib/howToPlay";
import type { CasinoGame } from "../../types";
import { Modal } from "../ui/modal";
import { ACCENT_CTA, GLASS } from "./styles";

// The lobby's banner carousel. Slides come from the club's
// settings.lobbyBanners (see lobbyBanners.ts) and crossfade every
// `intervalSec`; hovering or focusing the banner pauses it, the dots jump,
// and a horizontal swipe steps on touch screens. On mobile the copy sits at
// the bottom over an upward fade; from `md` it moves left over a sideways fade.
export function FeaturedBanner({
  slides,
  intervalSec,
  onPlay,
  preview = false,
}: {
  slides: ResolvedBanner[];
  intervalSec: number;
  onPlay: (slide: ResolvedBanner) => void;
  /** Settings preview: buttons are inert. */
  preview?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  // The slide whose "How it plays" sheet is open; rendered outside the
  // carousel so its hover/focus pausing and overflow clipping don't apply.
  const [rulesFor, setRulesFor] = useState<ResolvedBanner | null>(null);
  const touchX = useRef<number | null>(null);
  const count = slides.length;
  const active = count ? index % count : 0;

  useEffect(() => {
    if (count < 2 || paused) return;
    const t = window.setTimeout(() => setIndex((i) => (i + 1) % count), intervalSec * 1000);
    return () => window.clearTimeout(t);
  }, [active, count, paused, intervalSec]);

  if (!count) return null;

  const step = (d: number) => setIndex((i) => (((i + d) % count) + count) % count);

  return (
    <>
    <section
      aria-roledescription="carousel"
      aria-label="Club announcements"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
      }}
      className="relative h-[228px] overflow-hidden rounded-2xl border border-white/10 shadow-[0_8px_32px_rgb(var(--lobby-accent)/0.15)] sm:h-[260px] md:h-[320px]"
    >
      {slides.map((slide, i) => (
        <Slide
          key={slide.key}
          slide={slide}
          visible={i === active}
          onPlay={preview ? undefined : () => onPlay(slide)}
          onHowToPlay={preview ? undefined : () => setRulesFor(slide)}
          label={`${i + 1} of ${count}`}
        />
      ))}

      {count > 1 && (
        <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1.5 md:bottom-4 md:right-5 md:top-auto md:gap-2">
          <ArrowButton label="Previous banner" onClick={() => step(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </ArrowButton>
          {slides.map((s, i) => (
            <button
              key={s.key}
              type="button"
              aria-label={`Show banner ${i + 1}`}
              aria-current={i === active}
              onClick={() => setIndex(i)}
              className={cn(
                "h-[5px] rounded-full transition-all md:h-1.5",
                i === active ? "w-[18px] bg-white md:w-[22px]" : "w-[5px] bg-white/40 hover:bg-white/70 md:w-1.5"
              )}
            />
          ))}
          <ArrowButton label="Next banner" onClick={() => step(1)}>
            <ChevronRight className="h-4 w-4" />
          </ArrowButton>
        </div>
      )}
    </section>

    {rulesFor?.game && (
      <Modal onClose={() => setRulesFor(null)} size="md">
        <HowToPlaySheet
          game={rulesFor.game}
          onClose={() => setRulesFor(null)}
          onPlay={() => {
            const slide = rulesFor;
            setRulesFor(null);
            onPlay(slide);
          }}
        />
      </Modal>
    )}
    </>
  );
}

// The banner's "How it plays": the linked table's own how-to-play text (its
// settings.howToPlay), falling back to the built-in copy — the same text the
// game's info button shows.
function HowToPlaySheet({ game, onClose, onPlay }: { game: CasinoGame; onClose: () => void; onPlay: () => void }) {
  const builtIn = defaultGameInfo(game.game_type_id) ?? { title: game.custom_name, description: "" };
  const info = applyHowToPlay(builtIn, game.settings?.howToPlay);
  return (
    <div className="flex max-h-[85vh] flex-col overflow-hidden rounded-2xl border border-white/10 bg-card text-foreground">
      <div className="flex items-start justify-between gap-3 border-b border-white/10 p-5">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">How it plays</p>
          <h3 className="text-lg font-bold">{game.custom_name}</h3>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="rounded-lg p-1 text-muted-foreground transition-colors hover:text-foreground"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="space-y-4 overflow-y-auto p-5">
        {info.description && (
          <p className="whitespace-pre-line text-sm text-muted-foreground">{info.description}</p>
        )}
        {info.rules && info.rules.length > 0 && (
          <div>
            <p className="text-sm font-semibold">Rules</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
              {info.rules.map((rule, i) => (
                <li key={i}>{rule}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="flex justify-end border-t border-white/10 p-4">
        <PlayButton onClick={onPlay} className="h-10 px-5 text-sm" />
      </div>
    </div>
  );
}

function Slide({
  slide,
  visible,
  onPlay,
  onHowToPlay,
  label,
}: {
  slide: ResolvedBanner;
  visible: boolean;
  onPlay?: () => void;
  onHowToPlay?: () => void;
  label: string;
}) {
  const { preset } = slide;
  const hasGame = !!slide.game;
  // `inert` keeps hidden slides' buttons out of the tab order. React 18 has no
  // prop for it, so it's set on the element directly.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.inert = !visible;
  }, [visible]);
  return (
    <div
      role="group"
      aria-roledescription="slide"
      aria-label={label}
      aria-hidden={!visible}
      ref={ref}
      className={cn(
        "absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none",
        visible ? "opacity-100" : "pointer-events-none opacity-0"
      )}
    >
      <img
        src={preset.image}
        alt=""
        style={{ "--focus-m": preset.focus.mobile, "--focus-d": preset.focus.desktop } as React.CSSProperties}
        className="absolute inset-0 h-full w-full object-cover [object-position:var(--focus-m)] md:[object-position:var(--focus-d)]"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-background/95 via-background/65 to-background/5 md:bg-[linear-gradient(90deg,rgba(13,18,28,0.96)_0%,rgba(13,18,28,0.82)_30%,rgba(13,18,28,0.25)_58%,rgba(13,18,28,0)_76%)]"
      />
      <div aria-hidden className="absolute inset-0 hidden bg-gradient-to-t from-background/55 to-transparent to-40% md:block" />

      <div className="relative flex h-full flex-col items-start justify-end gap-2 p-4 sm:p-6 md:justify-start md:gap-3 md:px-10 md:py-[34px]">
        <span className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-amber-200 md:text-[11px]">
          <Sparkles className="h-3 w-3" />
          {slide.tag}
        </span>
        <h2 className="text-[28px] font-black leading-none tracking-[-0.025em] sm:text-[34px] md:max-w-[460px] md:text-[46px]">
          {slide.title}
        </h2>
        <div className="flex w-full items-center gap-2.5 md:w-auto">
          <span className="rounded-[9px] bg-gradient-to-r from-pink-600 to-pink-400 px-2.5 py-[5px] text-[13px] font-extrabold shadow-[0_6px_20px_rgba(219,39,119,0.4)] md:rounded-xl md:px-3.5 md:py-1.5 md:text-xl">
            <span className="md:hidden">{preset.highlight.short}</span>
            <span className="hidden md:inline">{preset.highlight.long}</span>
          </span>
          {hasGame && <PlayButton onClick={onPlay} className="ml-auto h-9 px-4 text-[13px] md:hidden" />}
        </div>
        <p className="hidden max-w-[410px] text-sm leading-normal text-white/75 md:block">{preset.description}</p>
        {hasGame && (
          <div className="mt-auto hidden gap-2.5 md:flex">
            <PlayButton onClick={onPlay} className="h-[42px] pl-[18px] pr-[22px] text-sm" />
            <button
              type="button"
              onClick={onHowToPlay}
              className={cn(
                GLASS,
                "flex h-[42px] items-center gap-2 rounded-[10px] pl-3.5 pr-[18px] text-sm font-semibold text-slate-200 transition-colors hover:bg-white/10"
              )}
            >
              <Info className="h-4 w-4" />
              How it plays
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ArrowButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/35 text-white backdrop-blur-md transition-colors hover:bg-black/55 md:h-8 md:w-8"
    >
      {children}
    </button>
  );
}

function PlayButton({ onClick, className }: { onClick?: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        ACCENT_CTA,
        "flex items-center gap-2 rounded-[10px] font-bold shadow-[0_8px_24px_rgb(var(--lobby-accent)/0.35)] transition-opacity hover:opacity-90",
        className
      )}
    >
      <Play className="h-3.5 w-3.5 fill-current" />
      Play now
    </button>
  );
}
