import { useState } from "react";
import { supabase } from "../../lib/supabase";
import { resolveRecentWins } from "../../lib/recentWins";
import type { Casino, CasinoSettings, RecentWinsSettings } from "../../types";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

// Settings → Special Features → Recent Wins. Stored under
// settings.specialFeatures.recentWins; get_recent_wins (migration 064) reads
// the same keys, so the toggle and minimum are enforced server-side too.
export function RecentWinsPanel({
  casino,
  onSaved,
}: {
  casino: Casino;
  onSaved: (settings: CasinoSettings) => void;
}) {
  const [draft, setDraft] = useState<RecentWinsSettings>(() =>
    resolveRecentWins(casino.settings?.specialFeatures?.recentWins)
  );
  // Kept as text so the field can be cleared while typing.
  const [minText, setMinText] = useState(() => String(draft.minAmount));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function patch(p: Partial<RecentWinsSettings>) {
    setDraft((d) => ({ ...d, ...p }));
  }

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    try {
      const recentWins = resolveRecentWins({ ...draft, minAmount: Number(minText) || 0 });
      const settings: CasinoSettings = {
        ...casino.settings,
        specialFeatures: { ...casino.settings?.specialFeatures, recentWins },
      };
      const { error } = await supabase.from("casinos").update({ settings }).eq("id", casino.id);
      if (error) throw error;
      setDraft(recentWins);
      setMinText(String(recentWins.minAmount));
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
        <h3 className="text-base font-semibold">Recent Wins</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          A strip in the lobby showing the biggest wins of the last 30 days, biggest first. Each player appears once, with their best win.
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
          <span className="block text-sm font-semibold">Show recent wins</span>
          <span className="block text-xs text-muted-foreground">
            When off, the strip is hidden from the lobby entirely.
          </span>
        </span>
      </label>

      <div className={cn("space-y-3", !draft.enabled && "opacity-60")}>
        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="rw-min">Minimum win (chips)</Label>
          <Input
            id="rw-min"
            type="number"
            min={0}
            step="any"
            value={minText}
            onChange={(e) => setMinText(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Smaller wins are left out. 0 shows every win.</p>
        </div>

        <label className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
          <input
            type="checkbox"
            checked={draft.showDate}
            onChange={(e) => patch({ showDate: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          <span className="flex-1">
            <span className="block text-sm font-semibold">Show date of win</span>
            <span className="block text-xs text-muted-foreground">
              Adds when each win happened (e.g. "Today 14:32") under the game name.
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
