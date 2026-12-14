import type { CasinoGame, LobbyBannerSlide, LobbyBannersSettings } from "../types";

/**
 * A ready-made banner an admin can put in the lobby carousel. Admins pick from
 * this list (and may retitle a slide) — they never supply an image URL or a
 * link, so a banner can only ever show bundled art and open one of the club's
 * own games.
 */
export interface BannerPreset {
  id: string;
  /** Shown in the settings picker. */
  name: string;
  image: string;
  /** CSS object-position on mobile / from md, keeping the art's subject in frame. */
  focus: { mobile: string; desktop: string };
  tag: string;
  title: string;
  /** The coloured pill under the title; `short` is used on mobile. */
  highlight: { short: string; long: string };
  description: string;
  /** Game type the Play button opens. Null: no button, the slide is just an announcement. */
  gameTypeId: string | null;
}

// Highlight/description copy comes from src/lib/gameInfo.ts (the engines'
// own rules), not invented numbers.
export const BANNER_PRESETS: BannerPreset[] = [
  {
    id: "olympus",
    name: "Gates of Olympus",
    image: "/olympus/gates-bg.webp",
    focus: { mobile: "55% 30%", desktop: "50% 30%" },
    tag: "New game",
    title: "Gates of Olympus",
    highlight: { short: "Orbs up to 50×", long: "Multiplier orbs up to 50×" },
    description:
      "Land 8 or more of a symbol anywhere on the 6×5 board. Wins tumble away, and every orb that drops adds to the round’s multiplier.",
    gameTypeId: "olympus",
  },
  {
    id: "roulette",
    name: "Roulette",
    image: "/banners/roulette.svg",
    focus: { mobile: "72% 50%", desktop: "50% 50%" },
    tag: "Table classic",
    title: "Roulette",
    highlight: { short: "Straight up 35:1", long: "A single number pays 35:1" },
    description:
      "An American wheel with 0 and 00. Back a single number, split the board, or play red or black at even money.",
    gameTypeId: "roulette",
  },
  {
    id: "blackjack",
    name: "Blackjack",
    image: "/banners/blackjack.svg",
    focus: { mobile: "74% 50%", desktop: "50% 50%" },
    tag: "Beat the dealer",
    title: "Blackjack",
    highlight: { short: "Blackjack pays 3:2", long: "A natural blackjack pays 3:2" },
    description:
      "Get closer to 21 than the dealer without going over. Split pairs, double down, and take insurance when the dealer shows an ace.",
    gameTypeId: "blackjack",
  },
  {
    id: "plinko",
    name: "Plinko",
    image: "/banners/plinko.svg",
    focus: { mobile: "70% 40%", desktop: "50% 50%" },
    tag: "Drop & win",
    title: "Plinko",
    highlight: { short: "Pick your risk", long: "Low, medium or high risk" },
    description:
      "Drop a ball down a 12-row peg board. The higher the risk, the bigger the multipliers waiting at the edges.",
    gameTypeId: "plinko",
  },
  {
    id: "mines",
    name: "Mines",
    image: "/banners/mines.svg",
    focus: { mobile: "72% 50%", desktop: "50% 50%" },
    tag: "Nerve test",
    title: "Mines",
    highlight: { short: "Cash out early", long: "Cash out after any safe tile" },
    description:
      "Hide 1 to 24 mines on a 5×5 grid. Every safe tile raises your multiplier — stop before you hit a mine.",
    gameTypeId: "mines",
  },
  {
    id: "slots",
    name: "Slots",
    image: "/banners/slots.svg",
    focus: { mobile: "72% 50%", desktop: "50% 50%" },
    tag: "Spin to win",
    title: "Slots",
    highlight: { short: "Line up the 7s", long: "Line up the lucky 7s" },
    description: "Pull the lever on the club's slot machine and match symbols across the reels.",
    gameTypeId: "slots",
  },
  {
    id: "welcome",
    name: "Welcome to the club",
    image: "/banners/welcome.svg",
    focus: { mobile: "72% 50%", desktop: "50% 50%" },
    tag: "Announcement",
    title: "Welcome to the club",
    highlight: { short: "Play-money only", long: "Free play-money chips" },
    description: "Grab a seat, check the house rules, and pick a game below. Good luck at the tables!",
    gameTypeId: null,
  },
];

export const MAX_BANNERS = 5;
export const MIN_INTERVAL_SEC = 3;
export const MAX_INTERVAL_SEC = 30;
export const MAX_TITLE_LENGTH = 40;
export const MAX_TAG_LENGTH = 24;

export const DEFAULT_LOBBY_BANNERS: LobbyBannersSettings = {
  enabled: true,
  slides: [{ presetId: "olympus" }],
  intervalSec: 6,
};

const PRESETS_BY_ID = new Map(BANNER_PRESETS.map((p) => [p.id, p]));

export function bannerPreset(id: string): BannerPreset | undefined {
  return PRESETS_BY_ID.get(id);
}

function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.replace(/\s+/g, " ").trim().slice(0, max);
  return t || undefined;
}

/**
 * Settings as stored (possibly absent, partial or hand-edited) → a complete
 * config. Unknown presets are dropped, duplicates of a slide are allowed (two
 * instances of a game), at most MAX_BANNERS are kept. An absent config is the
 * old behaviour: the Olympus banner. Never throws.
 */
export function resolveLobbyBanners(raw: unknown): LobbyBannersSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_LOBBY_BANNERS, slides: [...DEFAULT_LOBBY_BANNERS.slides] };
  const r = raw as Record<string, unknown>;
  const slides: LobbyBannerSlide[] = [];
  if (Array.isArray(r.slides)) {
    for (const s of r.slides) {
      if (slides.length >= MAX_BANNERS) break;
      if (!s || typeof s !== "object") continue;
      const o = s as Record<string, unknown>;
      if (typeof o.presetId !== "string" || !PRESETS_BY_ID.has(o.presetId)) continue;
      const slide: LobbyBannerSlide = { presetId: o.presetId };
      const title = cleanText(o.title, MAX_TITLE_LENGTH);
      const tag = cleanText(o.tag, MAX_TAG_LENGTH);
      if (title) slide.title = title;
      if (tag) slide.tag = tag;
      if (o.gameId === null) slide.gameId = null;
      else if (typeof o.gameId === "string" && o.gameId) slide.gameId = o.gameId.slice(0, 64);
      slides.push(slide);
    }
  }
  const iv = typeof r.intervalSec === "number" && Number.isFinite(r.intervalSec) ? Math.round(r.intervalSec) : DEFAULT_LOBBY_BANNERS.intervalSec;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : DEFAULT_LOBBY_BANNERS.enabled,
    slides,
    intervalSec: Math.min(MAX_INTERVAL_SEC, Math.max(MIN_INTERVAL_SEC, iv)),
  };
}

/** A slide ready to render: preset copy with any override applied, plus the game its button opens. */
export interface ResolvedBanner {
  key: string;
  preset: BannerPreset;
  tag: string;
  title: string;
  game: CasinoGame | null;
}

/**
 * The game one slide's Play button opens (see lobbyBannerSlides for the
 * order of preference), null for no button, or "hidden" when the slide
 * promotes a game type this club has no playable table of. `playable` must
 * already be filtered to playable games.
 */
export function slideLink(slide: LobbyBannerSlide, playable: CasinoGame[]): CasinoGame | null | "hidden" {
  if (slide.gameId === null) return null;
  const preset = PRESETS_BY_ID.get(slide.presetId);
  const typeId = preset?.gameTypeId ?? null;
  const game =
    playable.find((g) => g.id === slide.gameId) ?? (typeId ? playable.find((g) => g.game_type_id === typeId) : undefined);
  if (game) return game;
  return typeId ? "hidden" : null;
}

/**
 * Turns the config into the slides the lobby actually shows. The Play button
 * opens, in order of preference:
 *  - nothing, if the admin chose "no link" (`gameId: null`);
 *  - the chosen game, if it still exists here and is playable;
 *  - otherwise the first playable table of the preset's own game type.
 * A game slide that ends up with nothing to open is dropped rather than shown
 * with a dead button; a preset with no game type just shows without one.
 */
export function lobbyBannerSlides(
  config: LobbyBannersSettings,
  games: CasinoGame[],
  isPlayable: (g: CasinoGame) => boolean
): ResolvedBanner[] {
  if (!config.enabled) return [];
  const playable = games.filter(isPlayable);
  const out: ResolvedBanner[] = [];
  config.slides.forEach((s, i) => {
    const preset = PRESETS_BY_ID.get(s.presetId);
    if (!preset) return;
    const game = slideLink(s, playable);
    if (game === "hidden") return;
    out.push({ key: `${i}:${s.presetId}`, preset, tag: s.tag ?? preset.tag, title: s.title ?? preset.title, game });
  });
  return out;
}
