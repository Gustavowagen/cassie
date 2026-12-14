import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { useCasino } from "../hooks/useCasino";
import { useGames } from "../hooks/useGames";
import { useBalance } from "../hooks/useBalance";
import { useCasinoStore } from "../stores/casinoStore";
import { useAuthStore } from "../stores/authStore";
import type { CasinoGame, OlympusInstanceSettings, SlotsInstanceSettings, TumbleInstanceSettings } from "../types";
import { Olympus } from "../components/games/Olympus";
import { GAME_CATEGORY } from "../lib/lobby";
import { Blackjack } from "../components/games/Blackjack";
import { Mines } from "../components/games/Mines";
import { Plinko } from "../components/games/Plinko";
import { Roulette } from "../components/games/Roulette";
import { Dice } from "../components/games/Dice";
import { Slots } from "../components/games/Slots";
import { Tumble } from "../components/games/Tumble";
import { TugOfWar } from "../components/games/TugOfWar";
import { CrashScreen, ErrorBoundary } from "../components/ErrorBoundary";
import { DEFAULT_SLOTS_DESIGN_ID } from "../lib/slotsDesigns";
import { HowToPlayContext } from "../lib/howToPlay";

// The fullscreen route a big game opens on: /casino/:slug/play/:gameId.
//
// Every game — quick games and big games alike — plays here, fullscreen,
// rather than in a modal on top of the lobby. A big game is a painted
// scene with its own cabinet, and boxing that into a modal on top of the lobby
// wasted most of the screen, so it gets a page and the whole viewport.
//
// :gameId is the casino_games row id rather than the game type, because a
// casino can run two instances of the same game at different bet limits and
// the URL has to say which table you sat down at.

/**
 * Games with an implementation on this page, keyed by game_type_id. This is
 * what stops a game type that's been enabled but not yet built (or a
 * hand-typed id) from rendering a blank page.
 */
const FULLSCREEN_GAME_IDS = new Set([
  "olympus",
  "blackjack",
  "mines",
  "plinko",
  "roulette",
  "dice",
  "slots",
  "tumble",
  "tug_of_war",
]);

// Mirrors supabase/functions/slots/engine.ts's ALLOWED_REWARD_MODES /
// GameSettingsModal.tsx's copy of the same table. GameSettingsModal always
// saves a self-consistent (boardSize, rewardMode) pair, so this only
// matters for a settings row edited outside that modal (e.g. directly via
// the DB by the casino's own owner) — resolving through the gate here
// keeps what's passed into <Slots> consistent with what the server will
// actually resolve, rather than trusting a possibly-stale rewardMode on
// its own.
const SLOTS_ALLOWED_REWARD_MODES: Record<
  "3x3" | "3x4" | "5x3" | "3x6" | "4x6",
  ("single_row" | "full_board")[]
> = {
  "3x3": ["single_row"],
  "3x4": ["single_row"],
  "5x3": ["single_row", "full_board"],
  "3x6": ["single_row", "full_board"],
  "4x6": ["full_board"],
};

function resolveSlotsRewardMode(settings: SlotsInstanceSettings | undefined, boardSize: keyof typeof SLOTS_ALLOWED_REWARD_MODES) {
  const allowed = SLOTS_ALLOWED_REWARD_MODES[boardSize];
  return settings?.rewardMode === "full_board" && allowed.includes("full_board") ? "full_board" : allowed[0];
}


export function CasinoGame() {
  const { slug, gameId } = useParams<{ slug: string; gameId: string }>();
  const navigate = useNavigate();
  const { getCasinoBySlug } = useCasino();
  const { listCasinoGames } = useGames();
  const { currentCasino, membership, setCasino } = useCasinoStore();
  const { user, loading: authLoading } = useAuthStore();

  const [game, setGame] = useState<CasinoGame | null>(null);
  const [notFound, setNotFound] = useState(false);
  const { loading: balanceLoading } = useBalance(currentCasino?.id);

  const casinoReady = currentCasino?.slug === slug;

  useEffect(() => {
    if (!slug || casinoReady) return;
    getCasinoBySlug(slug).then((c) => (c ? setCasino(c) : setNotFound(true)));
  }, [slug, casinoReady]);

  useEffect(() => {
    if (!currentCasino || !casinoReady || !gameId) return;
    // Read fresh rather than trusting anything the lobby loaded earlier, so a
    // player always sits down to the admin's current bet limits and settings.
    listCasinoGames(currentCasino.id).then((games) => {
      const found = games.find((g) => g.id === gameId);
      if (found) setGame(found);
      else setNotFound(true);
    });
  }, [currentCasino?.id, casinoReady, gameId]);

  // Back to the lobby tab the game is filed under (Instant for blackjack,
  // mines, plinko; Slots for Olympus) rather than the lobby home.
  const exit = () =>
    navigate(`/casino/${slug}`, {
      state: { lobbyFilter: (game && GAME_CATEGORY[game.game_type_id]) ?? "all" },
    });

  if (!authLoading && !user) return <Navigate to="/auth" replace />;
  // Anything that isn't a live fullscreen game at this casino goes back to the
  // lobby — a deleted game, a hand-typed id, a quick game's id pasted into a
  // fullscreen URL, or a member-only game reached by someone who hasn't
  // joined yet (the casino page is where they can).
  if (notFound) return <Navigate to={`/casino/${slug}`} replace />;
  if (game && !FULLSCREEN_GAME_IDS.has(game.game_type_id))
    return <Navigate to={`/casino/${slug}`} replace />;
  if (casinoReady && !balanceLoading && !membership)
    return <Navigate to={`/casino/${slug}`} replace />;

  // The game seeds its balance from this prop once and then drives it from
  // settled responses, so it must not mount before the membership row is in —
  // seeded at 0 it would refuse every bet until the page was reloaded.
  if (!currentCasino || !game || !membership) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-muted-foreground">
        Loading...
      </div>
    );
  }

  const settings = game.settings as OlympusInstanceSettings | undefined;
  const slotsSettings = game.settings as SlotsInstanceSettings | undefined;
  const slotsBoardSize = slotsSettings?.boardSize ?? "5x3";
  const tumbleSettings = game.settings as TumbleInstanceSettings | undefined;

  return (
    // A crash inside one game stays inside it: the player gets a way back to
    // the lobby (balance is server-side, so nothing is lost) and it's reported
    // tagged with the game type.
    <ErrorBoundary
      name={`game:${game.game_type_id}`}
      resetKeys={[game.id]}
      fallback={({ reset }) => (
        <div className="flex h-screen h-[var(--app-vvh,100dvh)] w-full items-center justify-center bg-background">
          <CrashScreen
            title="This game crashed"
            message="Something went wrong while playing. Your balance is safe — any settled bet is stored on the server. The error has been reported."
            reset={reset}
            backHref={`/casino/${slug}`}
            backLabel="Back to lobby"
          />
        </div>
      )}
    >
      {/* This table's own "How to play" text, read by every game's GameInfoPanel. */}
      <HowToPlayContext.Provider value={game.settings?.howToPlay}>
      {game.game_type_id === "olympus" && (
        <Olympus
          casinoId={currentCasino.id}
          gameId={game.id}
          // Mirrors the olympus edge function's DEFAULT_HOUSE_EDGE fallback
          // (supabase/functions/olympus/engine.ts) for rows whose settings an
          // admin hasn't touched yet.
          houseEdge={settings?.houseEdge ?? 0.03}
          // Defaults ON, matching freeSpinsEnabled() server-side: the feature
          // buy is part of the game, so an unconfigured row plays the whole
          // thing rather than a cut-down version.
          freeSpinsEnabled={settings?.freeSpins?.enabled !== false}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      {game.game_type_id === "blackjack" && (
        <Blackjack
          casinoId={currentCasino.id}
          gameId={game.id}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      {game.game_type_id === "mines" && (
        <Mines
          casinoId={currentCasino.id}
          gameId={game.id}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      {game.game_type_id === "plinko" && (
        <Plinko
          casinoId={currentCasino.id}
          gameId={game.id}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      {game.game_type_id === "roulette" && (
        <Roulette
          casinoId={currentCasino.id}
          gameId={game.id}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      {game.game_type_id === "dice" && (
        <Dice
          casinoId={currentCasino.id}
          gameId={game.id}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      {game.game_type_id === "slots" && (
        <Slots
          casinoId={currentCasino.id}
          gameId={game.id}
          rewardMode={resolveSlotsRewardMode(slotsSettings, slotsBoardSize)}
          boardSize={slotsBoardSize}
          // Mirrors the slots edge function's DEFAULT_HOUSE_EDGE fallback
          // (supabase/functions/slots/engine.ts) for pre-existing rows.
          houseEdge={slotsSettings?.houseEdge ?? 0.02}
          design={slotsSettings?.design ?? DEFAULT_SLOTS_DESIGN_ID}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      {game.game_type_id === "tumble" && (
        <Tumble
          casinoId={currentCasino.id}
          gameId={game.id}
          // Mirrors the tumble edge function's DEFAULT_HOUSE_EDGE
          // fallback (supabase/functions/tumble/engine.ts) for rows whose
          // settings an admin hasn't touched yet.
          houseEdge={tumbleSettings?.houseEdge ?? 0.03}
          design={tumbleSettings?.design ?? DEFAULT_SLOTS_DESIGN_ID}
          // Passed raw: Tumble normalises it (missing fields, and the
          // pre-2026-08-30 minBet/maxBet names) via resolveFreeSpins.
          freeSpins={tumbleSettings?.freeSpins}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      {game.game_type_id === "tug_of_war" && (
        <TugOfWar
          casinoId={currentCasino.id}
          gameId={game.id}
          balance={membership.balance}
          minBet={game.min_bet}
          maxBet={game.max_bet}
          onExit={exit}
        />
      )}
      </HowToPlayContext.Provider>
    </ErrorBoundary>
  );
}
