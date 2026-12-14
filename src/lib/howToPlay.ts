import { createContext } from "react";
import { GAME_INFO, type GameInfoEntry } from "./gameInfo";

// Owner/admin-written "How to play" copy for one casino_games row, stored in
// casino_games.settings.howToPlay. Each part is independent: a blank
// description or an empty rule list falls back to the built-in text from
// gameInfo.ts, so a table only overrides what its admin actually wrote. It's
// per instance, so two tables of the same game can explain themselves
// differently.
//
// Shown as plain React text (never HTML), so it needs no sanitising beyond
// the length caps below.
export interface HowToPlaySettings {
  description?: string;
  rules?: string[];
}

export const MAX_HOW_TO_PLAY_DESCRIPTION = 1000;
export const MAX_HOW_TO_PLAY_RULES = 15;
export const MAX_HOW_TO_PLAY_RULE_LENGTH = 200;

/** Trimmed, capped, blank rules dropped. Never throws on malformed input. */
export function resolveHowToPlay(raw: unknown): { description: string; rules: string[] } {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const description =
    typeof o.description === "string" ? o.description.trim().slice(0, MAX_HOW_TO_PLAY_DESCRIPTION) : "";
  const rules = Array.isArray(o.rules)
    ? o.rules
        .filter((r): r is string => typeof r === "string")
        .map((r) => r.trim().slice(0, MAX_HOW_TO_PLAY_RULE_LENGTH))
        .filter(Boolean)
        .slice(0, MAX_HOW_TO_PLAY_RULES)
    : [];
  return { description, rules };
}

/** The built-in info with whatever parts this table's admin overrode. */
export function applyHowToPlay(info: GameInfoEntry, raw: unknown): GameInfoEntry {
  const custom = resolveHowToPlay(raw);
  return {
    ...info,
    description: custom.description || info.description,
    rules: custom.rules.length ? custom.rules : info.rules,
  };
}

/** Built-in info for a game type, for places with no game mounted (the lobby banner). */
export function defaultGameInfo(gameTypeId: string): GameInfoEntry | null {
  return (GAME_INFO as Record<string, GameInfoEntry | undefined>)[gameTypeId] ?? null;
}

/**
 * The open game's settings.howToPlay, provided once by CasinoGame.tsx so every
 * game's GameInfoPanel picks it up without each game threading it through.
 */
export const HowToPlayContext = createContext<unknown>(undefined);
