import { describe, expect, it } from "vitest";
import { DEFAULT_LOBBY_BANNERS, MAX_BANNERS, lobbyBannerSlides, resolveLobbyBanners } from "./lobbyBanners";
import type { CasinoGame } from "../types";

const game = (id: string, type: string): CasinoGame => ({
  id,
  casino_id: "c",
  game_type_id: type,
  custom_name: `${type} ${id}`,
  is_active: true,
  is_featured: false,
  min_bet: 1,
  max_bet: 100,
  settings: {},
});
const all = () => true;

describe("resolveLobbyBanners", () => {
  it("defaults to the Olympus banner when unset or malformed", () => {
    expect(resolveLobbyBanners(undefined)).toEqual(DEFAULT_LOBBY_BANNERS);
    expect(resolveLobbyBanners("nope")).toEqual(DEFAULT_LOBBY_BANNERS);
  });

  it("drops unknown presets and junk, caps at the max", () => {
    const r = resolveLobbyBanners({
      enabled: true,
      intervalSec: 6,
      slides: [
        { presetId: "evil", image: "https://x" },
        null,
        "roulette",
        ...Array.from({ length: 8 }, () => ({ presetId: "roulette" })),
      ],
    });
    expect(r.slides).toHaveLength(MAX_BANNERS);
    expect(r.slides.every((s) => s.presetId === "roulette")).toBe(true);
  });

  it("keeps only known keys and trims/caps text", () => {
    const r = resolveLobbyBanners({
      slides: [{ presetId: "mines", title: "  Big   night  ".padEnd(200, "x"), tag: "   ", href: "javascript:alert(1)", gameId: 5 }],
    });
    expect(r.slides[0]).toEqual({ presetId: "mines", title: expect.any(String) });
    expect(r.slides[0].title!.length).toBeLessThanOrEqual(40);
    expect(r.slides[0].title!.startsWith("Big night")).toBe(true);
  });

  it("clamps the interval", () => {
    expect(resolveLobbyBanners({ intervalSec: 0 }).intervalSec).toBe(3);
    expect(resolveLobbyBanners({ intervalSec: 1e9 }).intervalSec).toBe(30);
    expect(resolveLobbyBanners({ intervalSec: NaN }).intervalSec).toBe(6);
  });
});

describe("lobbyBannerSlides", () => {
  const games = [game("r1", "roulette"), game("r2", "roulette")];

  it("skips slides whose game the club doesn't have", () => {
    const cfg = resolveLobbyBanners({ slides: [{ presetId: "olympus" }, { presetId: "roulette" }, { presetId: "welcome" }] });
    expect(lobbyBannerSlides(cfg, games, all).map((s) => s.preset.id)).toEqual(["roulette", "welcome"]);
  });

  it("uses the pinned instance, falling back to the first playable one", () => {
    const pinned = resolveLobbyBanners({ slides: [{ presetId: "roulette", gameId: "r2" }] });
    expect(lobbyBannerSlides(pinned, games, all)[0].game?.id).toBe("r2");
    const gone = resolveLobbyBanners({ slides: [{ presetId: "roulette", gameId: "deleted" }] });
    expect(lobbyBannerSlides(gone, games, all)[0].game?.id).toBe("r1");
  });

  it("shows nothing when disabled", () => {
    expect(lobbyBannerSlides({ ...DEFAULT_LOBBY_BANNERS, enabled: false }, [game("o", "olympus")], all)).toEqual([]);
  });

  it("can link any game in the club, or nothing", () => {
    const club = [...games, game("m1", "mines")];
    const cross = resolveLobbyBanners({ slides: [{ presetId: "roulette", gameId: "m1" }, { presetId: "welcome", gameId: "r2" }] });
    expect(lobbyBannerSlides(cross, club, all).map((s) => s.game?.id)).toEqual(["m1", "r2"]);
    const none = resolveLobbyBanners({ slides: [{ presetId: "olympus", gameId: null }] });
    const shown = lobbyBannerSlides(none, [], all);
    expect(shown).toHaveLength(1);
    expect(shown[0].game).toBeNull();
  });

  it("never links an unplayable game", () => {
    const cfg = resolveLobbyBanners({ slides: [{ presetId: "welcome", gameId: "r1" }] });
    expect(lobbyBannerSlides(cfg, games, () => false)[0].game).toBeNull();
  });
});
