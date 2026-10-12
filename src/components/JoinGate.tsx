import { useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { supabase } from "../lib/supabase";
import { useAuthStore } from "../stores/authStore";
import { useCasino } from "../hooks/useCasino";
import { useJoinRequests } from "../hooks/useJoinRequests";
import { errorMessage } from "../lib/utils";
import type { Casino, CasinoMember, MyJoinRequest } from "../types";

interface Props {
  casino: Casino;
  onJoined: (member: CasinoMember) => void;
  onCasinoChanged: () => void;
}

const POLL_MS = 20_000;

export function JoinGate({ casino, onJoined, onCasinoChanged }: Props) {
  const { user } = useAuthStore();
  const { joinCasino } = useCasino();
  const { requestToJoin, cancelJoinRequest, getMyJoinRequest } = useJoinRequests();
  const [request, setRequest] = useState<MyJoinRequest | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Latest casino id, so a response for a casino we've since left (or after
  // unmount, when it is null) is dropped.
  const casinoIdRef = useRef<string | null>(casino.id);
  useEffect(() => {
    casinoIdRef.current = casino.id;
    return () => { casinoIdRef.current = null; };
  }, [casino.id]);

  const isPrivate = casino.is_private;
  const pending = request?.status === "pending";

  // The new membership never arrives on its own (useBalance only hears UPDATEs),
  // so read the row ourselves once a request is accepted.
  async function fetchMembership(): Promise<CasinoMember | null> {
    if (!user) return null;
    const { data, error: fetchError } = await supabase
      .from("casino_members")
      .select("*")
      .eq("casino_id", casino.id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (fetchError) throw fetchError;
    return (data as CasinoMember | null) ?? null;
  }

  useEffect(() => {
    setRequest(null);
    setCode("");
    setError(null);
    if (!isPrivate) return;
    let cancelled = false;
    getMyJoinRequest(casino.id)
      .then(async (r) => {
        if (cancelled) return;
        // Already accepted and still a member: go straight in. No row means
        // they were removed since, so the form is right.
        if (r?.status === "accepted") {
          const member = await fetchMembership();
          if (cancelled) return;
          if (member) {
            onJoined(member);
            return;
          }
        }
        setRequest(r);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err, "Failed to load your request"));
      });
    return () => { cancelled = true; };
    // getMyJoinRequest omitted: useJoinRequests() returns a fresh function every render.
  }, [casino.id, isPrivate]);

  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    const check = () => {
      getMyJoinRequest(casino.id)
        .then(async (r) => {
          if (cancelled) return;
          // Leave an accepted request looking pending until the membership is
          // in hand: flipping it early would stop this effect (and the poll)
          // before onJoined runs. A missing row or failed fetch retries next tick.
          if (r?.status === "accepted") {
            const member = await fetchMembership();
            if (cancelled || !member) return;
            onJoined(member);
            return;
          }
          setRequest(r);
        })
        .catch(() => {});
    };
    const interval = window.setInterval(check, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // Hook functions and fetchMembership omitted: they are recreated every render.
  }, [pending, casino.id]);

  async function handleJoin() {
    setBusy(true);
    setError(null);
    try {
      const member = await joinCasino(casino.id);
      if (casinoIdRef.current === casino.id) onJoined(member);
    } catch (err: unknown) {
      if (casinoIdRef.current !== casino.id) return;
      const message = errorMessage(err, "Failed to join");
      if (message.includes("club is private")) onCasinoChanged();
      else setError(message);
    } finally {
      if (casinoIdRef.current === casino.id) setBusy(false);
    }
  }

  async function handleRequest() {
    setBusy(true);
    setError(null);
    try {
      await requestToJoin(casino.id, code);
      const r = await getMyJoinRequest(casino.id);
      if (casinoIdRef.current === casino.id) setRequest(r);
    } catch (err: unknown) {
      if (casinoIdRef.current !== casino.id) return;
      const message = errorMessage(err, "Failed to send request");
      if (message.includes("club is open")) onCasinoChanged();
      else setError(message);
    } finally {
      if (casinoIdRef.current === casino.id) setBusy(false);
    }
  }

  async function handleCancel() {
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      await cancelJoinRequest(request.id);
      const r = await getMyJoinRequest(casino.id);
      if (casinoIdRef.current === casino.id) setRequest(r);
    } catch (err: unknown) {
      if (casinoIdRef.current === casino.id) setError(errorMessage(err, "Failed to cancel request"));
    } finally {
      if (casinoIdRef.current === casino.id) setBusy(false);
    }
  }

  return (
    <div className="rounded-xl bg-card border border-border p-10 text-center space-y-4">
      <p className="text-muted-foreground">
        You haven't joined this casino yet.
      </p>

      {!isPrivate && (
        <Button onClick={handleJoin} disabled={busy}>
          Join Casino ({casino.settings.startingBalance.toLocaleString()} starting chips)
        </Button>
      )}

      {isPrivate && pending && (
        <>
          <p className="text-sm">Request pending — an admin needs to accept you</p>
          <Button variant="outline" onClick={handleCancel} disabled={busy}>
            Cancel request
          </Button>
        </>
      )}

      {isPrivate && !pending && (
        <>
          {request?.status === "denied" && (
            <p className="text-sm text-muted-foreground">Your request was declined</p>
          )}
          <form
            className="mx-auto flex max-w-xs flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (code && !busy) handleRequest();
            }}
          >
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={6}
              autoCapitalize="characters"
              autoComplete="off"
              placeholder="Join code"
              aria-label="Join code"
              className="text-center font-mono tracking-widest"
            />
            <Button type="submit" disabled={!code || busy}>
              Request to join
            </Button>
          </form>
        </>
      )}

      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}
