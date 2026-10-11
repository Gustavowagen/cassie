import { useState } from "react";
import { useJoinRequests } from "../../hooks/useJoinRequests";
import type { Casino } from "../../types";
import { cn } from "../../lib/utils";

const OPTIONS: { isPrivate: boolean; label: string; description: string }[] = [
  { isPrivate: false, label: "Open", description: "Anyone can join instantly." },
  { isPrivate: true, label: "Private", description: "People enter the club code and an admin approves them." },
];

export function GeneralPanel({
  casino,
  onSaved,
}: {
  casino: Casino;
  onSaved: (isPrivate: boolean) => void;
}) {
  const { setCasinoPrivacy } = useJoinRequests();
  const [isPrivate, setIsPrivate] = useState(casino.is_private);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(next: boolean) {
    if (saving || next === isPrivate) return;
    const previous = isPrivate;
    setIsPrivate(next);
    setSaving(true);
    setError(null);
    try {
      await setCasinoPrivacy(casino.id, next);
      onSaved(next);
    } catch (err) {
      setIsPrivate(previous);
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <h3 className="font-semibold text-base">General</h3>
      <div>
        <p id="club-access-label" className="text-sm font-semibold">Club access</p>
        <div
          role="radiogroup"
          aria-labelledby="club-access-label"
          className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          {OPTIONS.map((opt) => {
            const selected = isPrivate === opt.isPrivate;
            return (
              <button
                key={opt.label}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={saving}
                onClick={() => choose(opt.isPrivate)}
                className={cn(
                  "rounded-xl border bg-card p-4 text-left transition-colors disabled:opacity-60",
                  selected ? "border-primary" : "border-border hover:border-foreground/30"
                )}
              >
                <p className="font-semibold text-sm">{opt.label}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{opt.description}</p>
              </button>
            );
          })}
        </div>
        {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
      </div>
    </div>
  );
}
