import { useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useCasino } from "../../hooks/useCasino";
import type { Casino } from "../../types";
import { errorMessage } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

// Owner-only danger zone under Settings → General. delete_casino (migration
// 067) checks ownership and the typed name again server-side, and every
// child table cascades from casinos.
export function DeleteClubPanel({ casino, onDeleted }: { casino: Casino; onDeleted: () => void }) {
  const { deleteCasino } = useCasino();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matches = typed.trim() === casino.name.trim();

  async function handleDelete() {
    if (!matches) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteCasino(casino.id, typed);
      onDeleted();
    } catch (err) {
      setError(errorMessage(err, "Could not delete the club"));
      setDeleting(false);
    }
  }

  return (
    <div className="rounded-xl border border-destructive/40 p-4 space-y-3">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
        <div>
          <p className="font-semibold text-sm">Delete club</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Permanently deletes {casino.name}, its games, every member's balance and all history. This cannot be
            undone.
          </p>
        </div>
      </div>

      {!open ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => setOpen(true)}
          className="text-destructive border-destructive/40 hover:bg-destructive/10"
        >
          <Trash2 className="h-4 w-4 mr-1.5" />
          Delete this club
        </Button>
      ) : (
        <div className="space-y-2">
          <label htmlFor="delete-club-confirm" className="block text-xs text-muted-foreground">
            Type <span className="font-semibold text-foreground">{casino.name}</span> to confirm
          </label>
          <Input
            id="delete-club-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleDelete()}
            autoComplete="off"
            disabled={deleting}
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setOpen(false);
                setTyped("");
                setError(null);
              }}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button size="sm" variant="destructive" onClick={handleDelete} disabled={!matches || deleting}>
              {deleting ? "Deleting…" : "Delete forever"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
