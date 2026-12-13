import { useState } from "react";
import { supabase } from "../../lib/supabase";
import {
  DEFAULT_LEADERBOARD,
  LEADERBOARD_MAX_SIZE,
  LEADERBOARD_MIN_SIZE,
  METRIC_OPTIONS,
  PERIOD_OPTIONS,
  leaderboardSubtitle,
  resolveLeaderboard,
} from "../../lib/leaderboard";
import type { Casino, CasinoSettings, LeaderboardSettings } from "../../types";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

const SELECT =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

// Settings → Special Features → Leaderboard. Stored under
// settings.specialFeatures.leaderboard; get_leaderboard (migration 066) reads
// the same keys, so everything except the card text is enforced server-side.
export function LeaderboardPanel({
  casino,
  onSaved,
}: {
  casino: Casino;
  onSaved: (settings: CasinoSettings) => void;
}) {
  const [draft, setDraft] = useState<LeaderboardSettings>(() =>
    resolveLeaderboard(casino.settings?.specialFeatures?.leaderboard)
  );
  // Kept as text so the field can be cleared while typing.
  const [sizeText, setSizeText] = useState(() => String(draft.size));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function patch(p: Partial<LeaderboardSettings>) {
    setDraft((d) => ({ ...d, ...p }));
  }

  const metricHint = METRIC_OPTIONS.find((o) => o.value === draft.metric)?.hint;

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    try {
      // Store the resolved config, so a half-typed value never reaches the DB.
      const leaderboard = resolveLeaderboard({ ...draft, size: Number(sizeText) || DEFAULT_LEADERBOARD.size });
      const settings: CasinoSettings = {
        ...casino.settings,
        specialFeatures: { ...casino.settings?.specialFeatures, leaderboard },
      };
      const { error } = await supabase.from("casinos").update({ settings }).eq("id", casino.id);
      if (error) throw error;
      setDraft(leaderboard);
      setSizeText(String(leaderboard.size));
      onSaved(settings);
      setMessage("Saved!");
      setTimeout(() => setMessage(null), 2000);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-base font-semibold">Leaderboard</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          A card in the lobby that opens a ranking of your players. You choose what they are ranked on and over what time.
        </p>
      </div>

      <label className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => patch({ enabled: e.target.checked })}
          className="h-4 w-4 accent-primary"
        />
        <span className="flex-1">
          <span className="block text-sm font-semibold">Enable Leaderboard</span>
          <span className="block text-xs text-muted-foreground">
            When off, the card is hidden from the lobby entirely.
          </span>
        </span>
      </label>

      <div className={cn("space-y-4", !draft.enabled && "opacity-60")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="lb-title">Card title</Label>
            <Input
              id="lb-title"
              maxLength={32}
              value={draft.title}
              placeholder={DEFAULT_LEADERBOARD.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lb-subtitle">Card subtitle</Label>
            <Input
              id="lb-subtitle"
              maxLength={60}
              value={draft.subtitle}
              // Shows what an empty field will display, which follows the
              // metric and period below.
              placeholder={leaderboardSubtitle({ ...draft, subtitle: "" })}
              onChange={(e) => patch({ subtitle: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lb-metric">Rank players by</Label>
            <select
              id="lb-metric"
              className={SELECT}
              value={draft.metric}
              onChange={(e) => patch({ metric: e.target.value as LeaderboardSettings["metric"] })}
            >
              {METRIC_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">{metricHint}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lb-period">Time period</Label>
            <select
              id="lb-period"
              className={SELECT}
              value={draft.period}
              disabled={draft.metric === "balance"}
              onChange={(e) => patch({ period: e.target.value as LeaderboardSettings["period"] })}
            >
              {PERIOD_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">A rolling window, counted back from now.</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lb-size">Players shown</Label>
            <Input
              id="lb-size"
              type="number"
              min={LEADERBOARD_MIN_SIZE}
              max={LEADERBOARD_MAX_SIZE}
              value={sizeText}
              onChange={(e) => setSizeText(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Between {LEADERBOARD_MIN_SIZE} and {LEADERBOARD_MAX_SIZE}.
            </p>
          </div>
        </div>

        <label className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
          <input
            type="checkbox"
            checked={draft.excludeStaff}
            onChange={(e) => patch({ excludeStaff: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          <span className="flex-1">
            <span className="block text-sm font-semibold">Hide staff from the ranking</span>
            <span className="block text-xs text-muted-foreground">
              Leaves out you, your admins and agents, so only regular players compete.
            </span>
          </span>
        </label>

        <label className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
          <input
            type="checkbox"
            checked={draft.showMyRank}
            onChange={(e) => patch({ showMyRank: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          <span className="flex-1">
            <span className="block text-sm font-semibold">Show each player their own rank</span>
            <span className="block text-xs text-muted-foreground">
              A player outside the top list sees their own position below it.
            </span>
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
        {message && <span className="text-sm text-muted-foreground">{message}</span>}
      </div>
    </div>
  );
}
