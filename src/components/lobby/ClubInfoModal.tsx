import { useState } from "react";
import { BookOpen, LogOut, Users, X } from "lucide-react";
import { Button } from "../ui/button";
import { Modal } from "../ui/modal";
import { formatChips } from "../../lib/utils";
import type { Casino } from "../../types";
import { GLASS } from "./styles";

interface Props {
  casino: Casino;
  balance: number;
  // The owner can't leave (leave_casino refuses); they transfer or delete instead.
  isOwner: boolean;
  onLeave: () => Promise<void>;
  onClose: () => void;
}

// Opened from the club name in the lobby top bar (and the desktop sidebar):
// what the club is, its house rules, and the way out.
export function ClubInfoModal({ casino, balance, isOwner, onLeave, onClose }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLeave() {
    setLeaving(true);
    setError(null);
    try {
      await onLeave();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to leave the club");
      setLeaving(false);
    }
  }

  return (
    <Modal onClose={() => (leaving ? undefined : onClose())} size="md">
      <div className={`rounded-2xl ${GLASS} overflow-hidden`}>
        <div className="flex items-start justify-between gap-3 p-5 border-b border-white/10">
          <div className="min-w-0">
            <p className="font-bold text-lg leading-tight truncate">{casino.name}</p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
              <Users className="h-3.5 w-3.5" />
              {casino.member_count} member{casino.member_count === 1 ? "" : "s"}
              <span aria-hidden>·</span>
              {casino.is_private ? "Private club" : "Open club"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={leaving}
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground transition-colors rounded-lg p-1"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {casino.description && (
            <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{casino.description}</p>
          )}

          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground mb-2">
              <BookOpen className="h-3.5 w-3.5" />
              House rules
            </p>
            {casino.rules ? (
              <p className="text-sm whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">{casino.rules}</p>
            ) : (
              <p className="text-sm text-muted-foreground">This club hasn't posted house rules yet.</p>
            )}
          </div>

          <div className="pt-4 border-t border-white/10">
            {isOwner ? (
              <p className="text-xs text-muted-foreground">
                You own this club. To leave it, transfer ownership to another member, or delete the club under
                Settings → General.
              </p>
            ) : !confirming ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirming(true)}
                className="w-full text-destructive border-destructive/40 hover:bg-destructive/10"
              >
                <LogOut className="h-4 w-4 mr-1.5" />
                Leave club
              </Button>
            ) : (
              <div className="space-y-3">
                <div>
                  <p className="font-semibold text-sm">Leave {casino.name}?</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    You'll lose access right away.
                    {casino.is_private
                      ? " To come back you'll need the club code and an admin's approval."
                      : " You can join again at any time with the club code."}{" "}
                    Your {formatChips(balance)} chips are kept for if you return.
                  </p>
                </div>
                {error && <p className="text-xs text-destructive">{error}</p>}
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setConfirming(false)} disabled={leaving}>
                    Cancel
                  </Button>
                  <Button size="sm" variant="destructive" onClick={handleLeave} disabled={leaving}>
                    {leaving ? "Leaving…" : "Yes, leave"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
