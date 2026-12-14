import { Plus, X } from "lucide-react";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import {
  MAX_HOW_TO_PLAY_DESCRIPTION,
  MAX_HOW_TO_PLAY_RULE_LENGTH,
  MAX_HOW_TO_PLAY_RULES,
  defaultGameInfo,
} from "../lib/howToPlay";

export interface HowToPlayDraft {
  description: string;
  rules: string[];
}

// "How to play" section of the add/edit game dialog. Blank fields mean "use
// the built-in text" (shown as placeholders), so a table only overrides what
// its admin writes. See src/lib/howToPlay.ts.
export function HowToPlayEditor({
  gameTypeId,
  value,
  onChange,
}: {
  gameTypeId: string;
  value: HowToPlayDraft;
  onChange: (next: HowToPlayDraft) => void;
}) {
  const builtIn = defaultGameInfo(gameTypeId);
  const isCustom = value.description.trim() !== "" || value.rules.some((r) => r.trim() !== "");

  const setRule = (i: number, text: string) =>
    onChange({ ...value, rules: value.rules.map((r, j) => (j === i ? text : r)) });

  return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">How to play</p>
          <p className="text-[11px] text-muted-foreground">
            Shown on the game's info button and the banner's "How it plays". Leave blank to use the
            built-in text.
          </p>
        </div>
        {builtIn &&
          (isCustom ? (
            <button
              type="button"
              onClick={() => onChange({ description: "", rules: [] })}
              className="shrink-0 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Reset to built-in
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                onChange({
                  description: builtIn.description,
                  rules: (builtIn.rules ?? []).slice(0, MAX_HOW_TO_PLAY_RULES),
                })
              }
              className="shrink-0 text-xs font-medium text-primary hover:underline"
            >
              Edit built-in text
            </button>
          ))}
      </div>

      <div>
        <Label htmlFor="game-settings-htp-description">Description</Label>
        <Textarea
          id="game-settings-htp-description"
          value={value.description}
          maxLength={MAX_HOW_TO_PLAY_DESCRIPTION}
          onChange={(e) => onChange({ ...value, description: e.target.value })}
          placeholder={builtIn?.description ?? "Explain how this game works"}
          className="mt-1.5 min-h-[80px]"
        />
      </div>

      <div className="space-y-1.5">
        <Label>Rules</Label>
        {value.rules.length === 0 && builtIn?.rules?.length ? (
          <p className="text-[11px] text-muted-foreground">
            Using the {builtIn.rules.length} built-in rule{builtIn.rules.length === 1 ? "" : "s"}.
          </p>
        ) : null}
        {value.rules.map((rule, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              aria-label={`Rule ${i + 1}`}
              value={rule}
              maxLength={MAX_HOW_TO_PLAY_RULE_LENGTH}
              onChange={(e) => setRule(i, e.target.value)}
              placeholder="A rule"
            />
            <button
              type="button"
              aria-label={`Remove rule ${i + 1}`}
              onClick={() => onChange({ ...value, rules: value.rules.filter((_, j) => j !== i) })}
              className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {value.rules.length < MAX_HOW_TO_PLAY_RULES && (
          <button
            type="button"
            onClick={() => onChange({ ...value, rules: [...value.rules, ""] })}
            className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <Plus className="h-3.5 w-3.5" />
            Add rule
          </button>
        )}
      </div>
    </div>
  );
}
