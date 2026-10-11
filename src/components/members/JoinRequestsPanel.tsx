import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { useJoinRequests } from "../../hooks/useJoinRequests";
import { avatarGradient, initialsOf } from "../../lib/utils";
import type { JoinRequest } from "../../types";

// Same frosted-glass surface as the members table in CasinoDashboard.
const GLASS = "bg-white/5 backdrop-blur-xl border border-white/10";
const CARD_GLOW = "shadow-[0_8px_32px_rgba(124,58,237,0.15)]";

export function JoinRequestsPanel({
  casinoId,
  pendingCount,
  onCountChange,
  onAccepted,
}: {
  casinoId: string;
  /** Live count from the dashboard; a mismatch with the shown list triggers a reload. */
  pendingCount: number;
  onCountChange: (count: number) => void;
  onAccepted: () => void;
}) {
  const { listJoinRequests, acceptJoinRequest, denyJoinRequest } = useJoinRequests();
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Only the latest load may write state, and none after unmount.
  const loadSeq = useRef(0);
  useEffect(() => () => { loadSeq.current = -1; }, []);

  async function refetch() {
    const seq = ++loadSeq.current;
    try {
      const list = await listJoinRequests(casinoId);
      if (loadSeq.current !== seq) return;
      setRequests(list);
      onCountChange(list.length);
    } catch (e) {
      if (loadSeq.current === seq) setError(errorMessage(e));
    }
  }

  useEffect(() => {
    setLoading(true);
    refetch().finally(() => setLoading(false));
    // listJoinRequests omitted: useJoinRequests() returns fresh functions every render.
  }, [casinoId]);

  // A request arrived or was resolved elsewhere. The panel's own actions
  // refetch and report the new length, so they never trigger this.
  useEffect(() => {
    if (!loading && pendingCount !== requests.length) refetch();
  }, [pendingCount, requests.length, loading]);

  async function act(request: JoinRequest, kind: "accept" | "deny") {
    setBusyId(request.id);
    setError(null);
    let accepted = false;
    try {
      if (kind === "accept") await acceptJoinRequest(request.id);
      else await denyJoinRequest(request.id);
      accepted = kind === "accept";
    } catch (e) {
      setError(errorMessage(e));
    }
    // Refetch either way: a failed action usually means someone else already
    // resolved the request, so the row should disappear.
    await refetch();
    setBusyId(null);
    if (accepted) onAccepted();
  }

  if (loading)
    return <p className="text-muted-foreground text-sm">Loading requests...</p>;

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-destructive">{error}</p>}
      {requests.length === 0 ? (
        <p className="text-muted-foreground text-sm">No pending requests.</p>
      ) : (
        <div className={`rounded-2xl ${GLASS} ${CARD_GLOW} overflow-hidden`}>
          {requests.map((r) => {
            const username = r.username ?? "Unknown";
            const busy = busyId === r.id;
            return (
              <div
                key={r.id}
                className="flex items-center gap-3 px-5 py-3 border-b border-white/[0.06] last:border-0"
              >
                <div
                  className="h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]"
                  style={{ background: avatarGradient(username) }}
                >
                  {initialsOf(username)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold truncate">{username}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(r.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button size="sm" disabled={busy} onClick={() => act(r, "accept")}>
                    Accept
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => act(r, "deny")}>
                    Deny
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Supabase errors are plain objects with a message, not Error instances.
function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  const msg = (e as { message?: unknown } | null)?.message;
  return typeof msg === "string" && msg ? msg : "Something went wrong";
}
