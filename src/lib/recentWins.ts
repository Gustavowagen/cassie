import type { RecentWinsSettings } from "../types";

export const DEFAULT_RECENT_WINS: RecentWinsSettings = {
  enabled: true,
  minAmount: 0,
  showDate: false,
};

/**
 * Settings as stored (possibly absent or partial) → a complete config. Mirrors
 * the defaults get_recent_wins (migration 064) applies server-side: on, no
 * minimum. Never throws.
 */
export function resolveRecentWins(raw: unknown): RecentWinsSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof RecentWinsSettings, unknown>>;
  const min = typeof r.minAmount === "number" && Number.isFinite(r.minAmount) ? Math.max(0, r.minAmount) : 0;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : DEFAULT_RECENT_WINS.enabled,
    minAmount: min,
    showDate: typeof r.showDate === "boolean" ? r.showDate : DEFAULT_RECENT_WINS.showDate,
  };
}

/** "Today 14:32", "Yesterday 09:05", or "12 Dec 18:40". */
export function formatWinDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const dayStart = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((dayStart(now) - dayStart(d)) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  const date = d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
  return `${date} ${time}`;
}
