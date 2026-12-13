import type { LeaderboardMetric, LeaderboardPeriod, LeaderboardSettings } from "../types";

export const LEADERBOARD_MIN_SIZE = 3;
export const LEADERBOARD_MAX_SIZE = 50;
const MAX_TITLE = 32;
const MAX_SUBTITLE = 60;

export const DEFAULT_LEADERBOARD: LeaderboardSettings = {
  enabled: true,
  title: "Leaderboard",
  subtitle: "",
  metric: "net_profit",
  period: "week",
  size: 10,
  excludeStaff: true,
  showMyRank: true,
};

export const METRIC_OPTIONS: { value: LeaderboardMetric; label: string; hint: string }[] = [
  { value: "net_profit", label: "Net profit", hint: "Chips won minus chips lost in games." },
  { value: "biggest_win", label: "Biggest single win", hint: "Each player's largest win in one round." },
  { value: "win_count", label: "Most wins", hint: "How many winning rounds each player has had." },
  { value: "balance", label: "Richest players", hint: "Current chip balance. The time period does not apply." },
];

export const PERIOD_OPTIONS: { value: LeaderboardPeriod; label: string }[] = [
  { value: "day", label: "Last 24 hours" },
  { value: "week", label: "Last 7 days" },
  { value: "month", label: "Last 30 days" },
  { value: "all", label: "All time" },
];

const PERIOD_PHRASE: Record<LeaderboardPeriod, string> = {
  day: "today",
  week: "this week",
  month: "this month",
  all: "of all time",
};

const METRICS = METRIC_OPTIONS.map((o) => o.value);
const PERIODS = PERIOD_OPTIONS.map((o) => o.value);

function text(v: unknown, max: number, fallback: string): string {
  return typeof v === "string" ? v.trim().slice(0, max) : fallback;
}

/**
 * Settings as stored (possibly absent, partial or malformed) → a complete
 * config. Mirrors the defaults get_leaderboard (migration 066) applies
 * server-side. Never throws.
 */
export function resolveLeaderboard(raw: unknown): LeaderboardSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof LeaderboardSettings, unknown>>;
  const d = DEFAULT_LEADERBOARD;
  const size =
    typeof r.size === "number" && Number.isFinite(r.size)
      ? Math.min(LEADERBOARD_MAX_SIZE, Math.max(LEADERBOARD_MIN_SIZE, Math.round(r.size)))
      : d.size;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    title: text(r.title, MAX_TITLE, d.title) || d.title,
    subtitle: text(r.subtitle, MAX_SUBTITLE, d.subtitle),
    metric: METRICS.includes(r.metric as LeaderboardMetric) ? (r.metric as LeaderboardMetric) : d.metric,
    period: PERIODS.includes(r.period as LeaderboardPeriod) ? (r.period as LeaderboardPeriod) : d.period,
    size,
    excludeStaff: typeof r.excludeStaff === "boolean" ? r.excludeStaff : d.excludeStaff,
    showMyRank: typeof r.showMyRank === "boolean" ? r.showMyRank : d.showMyRank,
  };
}

/** The card subtitle: the owner's own text, else one derived from the settings. */
export function leaderboardSubtitle(c: LeaderboardSettings): string {
  if (c.subtitle) return c.subtitle;
  if (c.metric === "balance") return "See who has the most chips";
  return `See who’s on top ${PERIOD_PHRASE[c.period]}`;
}

/** Heading under the modal title, e.g. "Net profit · Last 7 days". */
export function leaderboardCaption(c: LeaderboardSettings): string {
  const metric = METRIC_OPTIONS.find((o) => o.value === c.metric)!.label;
  if (c.metric === "balance") return metric;
  return `${metric} · ${PERIOD_OPTIONS.find((o) => o.value === c.period)!.label}`;
}

export function formatLeaderboardValue(metric: LeaderboardMetric, value: number): string {
  if (metric === "win_count") return `${value.toLocaleString("en-US")} ${value === 1 ? "win" : "wins"}`;
  const s = Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return value < 0 ? `−${s}` : s;
}
