import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabase";
import {
  BANNER_PRESETS,
  MAX_BANNERS,
  MAX_INTERVAL_SEC,
  MAX_TAG_LENGTH,
  MAX_TITLE_LENGTH,
  MIN_INTERVAL_SEC,
  bannerPreset,
  lobbyBannerSlides,
  resolveLobbyBanners,
  slideLink,
} from "../../lib/lobbyBanners";
import type { Casino, CasinoGame, CasinoSettings, LobbyBannerSlide, LobbyBannersSettings } from "../../types";
import { cn } from "../../lib/utils";
import { GAME_INFO } from "../../lib/gameInfo";
import { FeaturedBanner } from "../lobby/FeaturedBanner";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

// Settings → Club Appearance → Lobby banners. Stored under
// settings.lobbyBanners; admins pick bundled presets only (no image URLs or
// links), so what lands in the lobby is always our art opening one of the
// club's own games.
export function LobbyBannersPanel({
  casino,
  games,
  isPlayable,
  onSaved,
}: {
  casino: Casino;
  games: CasinoGame[];
  isPlayable: (g: CasinoGame) => boolean;
  onSaved: (settings: CasinoSettings) => void;
}) {
  const [draft, setDraft] = useState<LobbyBannersSettings>(() => resolveLobbyBanners(casino.settings?.lobbyBanners));
  const [intervalText, setIntervalText] = useState(() => String(draft.intervalSec));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const full = draft.slides.length >= MAX_BANNERS;
  const playable = useMemo(() => games.filter(isPlayable), [games, isPlayable]);
  // Every playable game in the club, grouped by game type for the picker.
  const gameGroups = useMemo(() => {
    const groups = new Map<string, CasinoGame[]>();
    for (const g of playable) {
      const type = gameTypeName(g.game_type_id);
      groups.set(type, [...(groups.get(type) ?? []), g]);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [playable]);
  const previewSlides = useMemo(
    () => lobbyBannerSlides({ ...draft, enabled: true }, games, isPlayable),
    [draft, games, isPlayable]
  );

  function patchSlide(i: number, p: Partial<LobbyBannerSlide>) {
    setDraft((d) => ({ ...d, slides: d.slides.map((s, j) => (j === i ? { ...s, ...p } : s)) }));
  }
  function move(i: number, by: number) {
    setDraft((d) => {
      const slides = [...d.slides];
      const j = i + by;
      if (j < 0 || j >= slides.length) return d;
      [slides[i], slides[j]] = [slides[j], slides[i]];
      return { ...d, slides };
    });
  }
  function remove(i: number) {
    setDraft((d) => ({ ...d, slides: d.slides.filter((_, j) => j !== i) }));
  }
  function add(presetId: string) {
    setDraft((d) => (d.slides.length >= MAX_BANNERS ? d : { ...d, slides: [...d.slides, { presetId }] }));
  }

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    try {
      const lobbyBanners = resolveLobbyBanners({ ...draft, intervalSec: Number(intervalText) });
      const settings: CasinoSettings = { ...casino.settings, lobbyBanners };
      const { error } = await supabase.from("casinos").update({ settings }).eq("id", casino.id);
      if (error) throw error;
      setDraft(lobbyBanners);
      setIntervalText(String(lobbyBanners.intervalSec));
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
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Lobby banners</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          The announcement carousel at the top of your lobby. Pick up to {MAX_BANNERS} banners; they rotate in the order below.
        </p>
      </div>

      <label className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
          className="h-4 w-4 accent-primary"
        />
        <span className="flex-1">
          <span className="block text-sm font-semibold">Show banners</span>
          <span className="block text-xs text-muted-foreground">When off, the lobby opens straight onto the promo cards.</span>
        </span>
      </label>

      <div className={cn("space-y-4", !draft.enabled && "opacity-60")}>
        <div className="space-y-1.5">
          <Label>Preview</Label>
          {previewSlides.length ? (
            <FeaturedBanner slides={previewSlides} intervalSec={Math.max(MIN_INTERVAL_SEC, Number(intervalText) || 0)} onPlay={() => {}} preview />
          ) : (
            <div className="flex h-[120px] items-center justify-center rounded-2xl border border-dashed border-border text-sm text-muted-foreground">
              No banners will show — add one below.
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label>
            Your banners{" "}
            <span className="font-normal text-muted-foreground">
              ({draft.slides.length}/{MAX_BANNERS})
            </span>
          </Label>
          {draft.slides.length === 0 && <p className="text-xs text-muted-foreground">None yet.</p>}
          {draft.slides.map((slide, i) => {
            const preset = bannerPreset(slide.presetId)!;
            const link = slideLink(slide, playable);
            const hidden = link === "hidden";
            // What the picker shows: the game the button actually opens now,
            // or "none" for no button.
            const linkValue = link && link !== "hidden" ? link.id : NO_LINK;
            return (
              <div key={i} className="flex gap-3 rounded-xl border border-border bg-card p-3">
                <img src={preset.image} alt="" style={{ objectPosition: preset.focus.mobile }} className="h-16 w-28 shrink-0 rounded-lg object-cover" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{preset.name}</p>
                      {hidden && (
                        <p className="text-xs text-amber-500">
                          Hidden — this club has no {preset.name} table. Pick another game or “No link”.
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      <IconButton label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp className="h-4 w-4" />
                      </IconButton>
                      <IconButton label="Move down" disabled={i === draft.slides.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown className="h-4 w-4" />
                      </IconButton>
                      <IconButton label={`Remove ${preset.name}`} danger onClick={() => remove(i)}>
                        <Trash2 className="h-4 w-4" />
                      </IconButton>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      aria-label="Label"
                      value={slide.tag ?? ""}
                      maxLength={MAX_TAG_LENGTH}
                      placeholder={`Label: ${preset.tag}`}
                      onChange={(e) => patchSlide(i, { tag: e.target.value || undefined })}
                    />
                    <Input
                      aria-label="Headline"
                      value={slide.title ?? ""}
                      maxLength={MAX_TITLE_LENGTH}
                      placeholder={`Headline: ${preset.title}`}
                      onChange={(e) => patchSlide(i, { title: e.target.value || undefined })}
                    />
                  </div>
                  <label className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                    <span className="shrink-0 text-xs font-medium text-muted-foreground">Play opens</span>
                    <select
                      aria-label={`Play opens (${preset.name})`}
                      value={hidden ? "" : linkValue}
                      onChange={(e) => patchSlide(i, { gameId: e.target.value === NO_LINK ? null : e.target.value })}
                      className="h-9 w-full min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
                    >
                      {hidden && (
                        <option value="" disabled>
                          Pick a game…
                        </option>
                      )}
                      <option value={NO_LINK}>No link — just the image and text</option>
                      {gameGroups.map(([type, list]) => (
                        <optgroup key={type} label={type}>
                          {list.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.custom_name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        <div className="space-y-2">
          <Label>Add a banner</Label>
          {full && <p className="text-xs text-muted-foreground">You have {MAX_BANNERS} banners — remove one to add another.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {BANNER_PRESETS.map((p) => {
              const used = draft.slides.some((s) => s.presetId === p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={full}
                  onClick={() => add(p.id)}
                  className="group relative overflow-hidden rounded-xl border border-border text-left transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border"
                >
                  <img src={p.image} alt="" style={{ objectPosition: p.focus.mobile }} className="h-20 w-full object-cover" />
                  <span className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold">
                    {used ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Plus className="h-3.5 w-3.5 text-muted-foreground" />}
                    {p.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="lb-interval">Seconds per banner</Label>
          <Input
            id="lb-interval"
            type="number"
            min={MIN_INTERVAL_SEC}
            max={MAX_INTERVAL_SEC}
            value={intervalText}
            onChange={(e) => setIntervalText(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {MIN_INTERVAL_SEC}–{MAX_INTERVAL_SEC} seconds. Rotation pauses while a player hovers the banner.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : "Save banners"}
        </Button>
        {message && <span className="text-sm text-muted-foreground">{message}</span>}
      </div>
    </div>
  );
}

const NO_LINK = "__none";

function gameTypeName(id: string): string {
  return (GAME_INFO as Record<string, { title: string } | undefined>)[id]?.title ?? id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted disabled:opacity-30 disabled:hover:bg-transparent",
        danger ? "hover:text-destructive" : "hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}
