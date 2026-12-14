import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Copy, Check, Users, BarChart2, X, ChevronLeft, ChevronRight, Gamepad2, Settings, Palette, Trash2, ArrowLeftRight, ArrowLeft, Star, Sparkles, SlidersHorizontal, Trophy, Crown, UserMinus } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Badge } from "../components/ui/badge";
import { Label } from "../components/ui/label";
import { supabase } from "../lib/supabase";
import { DateRangePicker } from "../components/ui/datepicker";
import { useCasino } from "../hooks/useCasino";
import { useBalance } from "../hooks/useBalance";
import { useCasinoStore } from "../stores/casinoStore";
import { useAuthStore } from "../stores/authStore";
import { useGames } from "../hooks/useGames";
import { useChipRequests } from "../hooks/useChipRequests";
import { useJoinRequests } from "../hooks/useJoinRequests";
import { cn, formatChips, gradientFromColor, avatarGradient, initialsOf } from "../lib/utils";
import type { CasinoMemberWithProfile, GameType, CasinoGame, Casino, CasinoTheme } from "../types";
import { Modal } from "../components/ui/modal";
import { GamesLobby } from "../components/lobby/GamesLobby";
import { GameSettingsModal } from "../components/GameSettingsModal";
import { CoverPicker } from "../components/CoverPicker";
import { ChipLedgerPanel } from "../components/ChipLedgerPanel";
import { GAME_ART } from "../lib/gameArt";
import { SpecialFeaturesPanel } from "../components/settings/SpecialFeaturesPanel";
import { RecentWinsPanel } from "../components/settings/RecentWinsPanel";
import { LeaderboardPanel } from "../components/settings/LeaderboardPanel";
import { LobbyBannersPanel } from "../components/settings/LobbyBannersPanel";
import { resolveDailySpin } from "../lib/dailySpin";
import { resolveRecentWins } from "../lib/recentWins";
import { resolveLeaderboard } from "../lib/leaderboard";
import { JoinGate } from "../components/JoinGate";
import { GeneralPanel } from "../components/settings/GeneralPanel";
import { DeleteClubPanel } from "../components/settings/DeleteClubPanel";
import { JoinRequestsPanel } from "../components/members/JoinRequestsPanel";

// Frosted-glass surface + glow, matching the homepage's glassmorphic redesign.
const GLASS = "bg-white/5 backdrop-blur-xl border border-white/10";
const CARD_GLOW = "shadow-[0_8px_32px_rgba(124,58,237,0.15)]";
const CTA_GRADIENT = "bg-gradient-to-r from-primary to-indigo-400 hover:opacity-90";

// Game types with a real playable UI. Others can be enabled by the owner
// but won't show on this page until they're implemented.
const PLAYABLE_GAME_IDS = new Set(["blackjack", "roulette", "dice", "mines", "slots", "plinko", "tumble", "olympus", "tug_of_war"]);
const MANAGED_GAME_IDS = ["blackjack", "slots", "tumble", "olympus", "roulette", "dice", "mines", "plinko", "tug_of_war"];

type OwnerTab = "games" | "members" | "stats" | "trades" | "settings";

function displayRole(member: CasinoMemberWithProfile, casinoOwnerId: string): "creator" | "admin" | "agent" | "member" {
  if (member.user_id === casinoOwnerId) return "creator";
  if (member.role === "admin") return "admin";
  if (member.role === "agent") return "agent";
  return "member";
}

function roleBadgeClass(role: "creator" | "admin" | "agent" | "member"): string {
  if (role === "creator") return "bg-primary/20 text-primary";
  if (role === "admin") return "bg-amber-500/20 text-amber-600 dark:text-amber-400";
  if (role === "agent") return "bg-sky-500/20 text-sky-600 dark:text-sky-400";
  return "bg-muted text-muted-foreground";
}

// Pending-request count for a casino-scoped table. Any insert/update on the
// casino's rows (chip_requests: migration 055, join_requests: migration 060)
// triggers a refetch; a slow poll covers a dropped realtime connection, and the
// returned setter lets the panel that resolves requests report its own changes
// so the dot clears the moment the last one is handled.
function usePendingCount(
  enabled: boolean,
  casinoId: string | undefined,
  table: "chip_requests" | "join_requests",
  load: (casinoId: string) => Promise<unknown[]>,
): [number, (n: number) => void] {
  const [count, setCount] = useState(0);
  // Hook functions are fresh references every render; read the latest through a ref.
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!enabled || !casinoId) {
      setCount(0);
      return;
    }
    let cancelled = false;
    const refresh = () => {
      loadRef.current(casinoId)
        .then((reqs) => { if (!cancelled) setCount(reqs.length); })
        .catch(() => {});
    };
    refresh();
    const channel = supabase
      .channel(`${table.replace("_", "-")}-${casinoId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: `casino_id=eq.${casinoId}` },
        refresh,
      )
      .subscribe();
    const interval = window.setInterval(refresh, 180_000);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, casinoId, table]);
  return [count, setCount];
}

export function CasinoDashboard() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { getCasinoBySlug, getCasinoMembers, getMemberNotes, setMemberNote, giveChips, removeChips, setMemberRole, assignMemberAgent, transferOwnership, removeMember, leaveCasino, getMemberProfitLoss } = useCasino();
  const { currentCasino, membership, setCasino, setMembership } = useCasinoStore();
  const { user } = useAuthStore();
  useBalance(currentCasino?.id);

  const [activeTab, setActiveTab] = useState<OwnerTab>("games");
  const [members, setMembers] = useState<CasinoMemberWithProfile[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  // Admin-only notes, keyed by user_id. Stays empty for agents (RLS).
  const [memberNotes, setMemberNotes] = useState<Record<string, string>>({});
  const [codeCopied, setCodeCopied] = useState(false);
  const [selectedMember, setSelectedMember] = useState<CasinoMemberWithProfile | null>(null);

  const { listGameTypes, listCasinoGames, createGame, updateGame, deleteGame, setGameFeatured } = useGames();
  const [gameTypes, setGameTypes] = useState<GameType[]>([]);
  const [casinoGames, setCasinoGames] = useState<CasinoGame[]>([]);

  useEffect(() => {
    if (!currentCasino) return;
    listGameTypes().then(setGameTypes);
    listCasinoGames(currentCasino.id).then(setCasinoGames);
  }, [currentCasino?.id]);

  useEffect(() => {
    if (!slug) return;
    getCasinoBySlug(slug).then((c) => {
      if (!c) navigate("/");
      else setCasino(c);
    });
  }, [slug]);

  const isOwner = user?.id === currentCasino?.owner_id;
  const isAdmin = membership?.role === "admin";
  const isAgent = membership?.role === "agent";
  const canManageMembers = isOwner || isAdmin;
  const canViewMembers = canManageMembers || isAgent;

  // Admins see a dot on the Trades tab while any chip request is pending, and
  // on the Members tab while any join request is. See usePendingCount.
  const { listChipRequests } = useChipRequests();
  const { listJoinRequests } = useJoinRequests();
  const [pendingRequestCount, setPendingRequestCount] = usePendingCount(
    canManageMembers, currentCasino?.id, "chip_requests", listChipRequests,
  );
  const [pendingJoinCount, setPendingJoinCount] = usePendingCount(
    canManageMembers, currentCasino?.id, "join_requests", listJoinRequests,
  );
  const [membersView, setMembersView] = useState<"members" | "requests">("members");
  // Private clubs always get the Requests subtab; open ones only while
  // requests from before they were opened are still pending.
  const showRequests = canManageMembers && !!currentCasino && (currentCasino.is_private || pendingJoinCount > 0);
  useEffect(() => {
    if (!showRequests && membersView === "requests") setMembersView("members");
  }, [showRequests, membersView]);

  useEffect(() => {
    if (!canViewMembers || !currentCasino || activeTab !== "members") return;
    setMembersLoading(true);
    getCasinoMembers(currentCasino.id)
      .then(setMembers)
      .finally(() => setMembersLoading(false));
    if (canManageMembers) {
      getMemberNotes(currentCasino.id)
        .then(setMemberNotes)
        .catch(() => setMemberNotes({}));
    } else {
      setMemberNotes({});
    }
  }, [isOwner, isAdmin, isAgent, currentCasino?.id, activeTab, membership?.id]);

  async function handleSaveNote(userId: string, note: string) {
    if (!currentCasino) return;
    await setMemberNote(currentCasino.id, userId, note);
    setMemberNotes((prev) => {
      const next = { ...prev };
      const trimmed = note.trim();
      if (trimmed) next[userId] = trimmed;
      else delete next[userId];
      return next;
    });
  }

  function handlePlayGame(instance: CasinoGame) {
    if (!currentCasino) return;
    // Every game plays fullscreen on its own route. CasinoGame refetches the
    // row itself, so the player always sits down to the admin's latest bet
    // limits and there's nothing to reload here first.
    navigate(`/casino/${currentCasino.slug}/play/${instance.id}`);
  }

  function copyJoinCode() {
    if (!currentCasino) return;
    navigator.clipboard.writeText(currentCasino.join_code);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  }

  async function handleGiveChips(userId: string, amount: number) {
    if (!currentCasino) return;
    await giveChips(currentCasino.id, userId, amount);
    getCasinoMembers(currentCasino.id).then((updated) => {
      setMembers(updated);
      if (selectedMember) {
        const refreshed = updated.find((m) => m.user_id === userId);
        if (refreshed) setSelectedMember(refreshed);
      }
    });
  }

  async function handleRemoveChips(userId: string, amount: number) {
    if (!currentCasino) return;
    await removeChips(currentCasino.id, userId, amount);
    getCasinoMembers(currentCasino.id).then((updated) => {
      setMembers(updated);
      if (selectedMember) {
        const refreshed = updated.find((m) => m.user_id === userId);
        if (refreshed) setSelectedMember(refreshed);
      }
    });
  }

  async function handleRoleChange(userId: string, newRole: "member" | "admin" | "agent") {
    if (!currentCasino) return;
    await setMemberRole(currentCasino.id, userId, newRole);
    getCasinoMembers(currentCasino.id).then((updated) => {
      setMembers(updated);
      if (selectedMember?.user_id === userId) {
        const refreshed = updated.find((m) => m.user_id === userId);
        if (refreshed) setSelectedMember(refreshed);
      }
    });
  }

  async function handleAssignAgent(userId: string, agentUserId: string | null) {
    if (!currentCasino) return;
    await assignMemberAgent(currentCasino.id, userId, agentUserId);
    getCasinoMembers(currentCasino.id).then((updated) => {
      setMembers(updated);
      if (selectedMember?.user_id === userId) {
        const refreshed = updated.find((m) => m.user_id === userId);
        if (refreshed) setSelectedMember(refreshed);
      }
    });
  }

  async function handleTransferOwnership(userId: string) {
    if (!currentCasino) return;
    await transferOwnership(currentCasino.id, userId);
    setCasino({ ...currentCasino, owner_id: userId });
    setSelectedMember(null);
    getCasinoMembers(currentCasino.id).then(setMembers);
  }

  async function handleLeave() {
    if (!currentCasino) return;
    await leaveCasino(currentCasino.id);
    setMembership(null);
    navigate("/");
  }

  function handleClubDeleted() {
    setMembership(null);
    setCasino(null);
    navigate("/");
  }

  async function handleRemoveMember(userId: string) {
    if (!currentCasino) return;
    await removeMember(currentCasino.id, userId);
    setSelectedMember(null);
    setMembers((prev) => prev.filter((m) => m.user_id !== userId));
    setCasino({ ...currentCasino, member_count: Math.max(currentCasino.member_count - 1, 0) });
    getCasinoMembers(currentCasino.id).then(setMembers);
  }

  if (!currentCasino)
    return (
      <div className="text-center py-16 text-muted-foreground">
        Loading casino...
      </div>
    );

  const { theme, name, description, join_code, member_count } = currentCasino;
  const isMember = Boolean(membership);
  const showTabs = canManageMembers || isMember;
  // The Games tab lobby carries its own top bar (back, casino, balance), so
  // the classic header only shows on the other tabs and the join prompts.
  const inLobby = showTabs && activeTab === "games";

  return (
    <div className={`space-y-6 ${showTabs ? "pb-28 md:pb-24" : ""}`}>
      {!inLobby && (
        <>
          <button
            type="button"
            onClick={() => navigate("/")}
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Casinos
          </button>

          {/* Casino header */}
          <div
            className="relative rounded-2xl overflow-hidden border border-border min-h-[220px] md:min-h-[280px]"
            style={
              theme.backgroundUrl
                ? undefined
                : { background: gradientFromColor(theme.primaryColor) }
            }
          >
            {theme.backgroundUrl && (
              <img
                src={theme.backgroundUrl}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
                style={{ objectPosition: "50% 35%" }}
              />
            )}
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/10"
            />
            <div className="relative p-6 md:p-8 flex flex-wrap items-end h-full gap-5">
              <div className="flex-1 min-w-[10rem]">
                <h1 className="text-3xl md:text-4xl font-bold text-white drop-shadow break-words">
                  {name}
                </h1>
                {description && (
                  <p className="text-white/75 mt-1 text-sm md:text-base max-w-xl">
                    {description}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3 mt-3">
                  <span className="text-white/60 text-sm">
                    {member_count === 0
                      ? "No members yet"
                      : `${member_count} member${member_count === 1 ? "" : "s"}`}
                  </span>
                  {(isMember || isOwner) && (
                    <button
                      type="button"
                      onClick={copyJoinCode}
                      className="flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-3 py-1 text-xs font-mono font-semibold text-white transition-colors"
                    >
                      <span>Code: {join_code}</span>
                      {codeCopied ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  )}
                </div>
              </div>
              {membership && (
                <Badge className="shrink-0 text-sm px-3 py-1 bg-white/20 text-white border-white/30">
                  {formatChips(membership.balance)} chips
                </Badge>
              )}
            </div>
          </div>
        </>
      )}

      {/* Not logged in */}
      {!user && (
        <div className="rounded-xl bg-card border border-border p-10 text-center space-y-4">
          <p className="text-muted-foreground">Sign in to join and play.</p>
          <Button onClick={() => navigate("/auth")}>Sign In</Button>
        </div>
      )}

      {/* Logged in, not a member */}
      {user && !isMember && !isOwner && (
        <JoinGate
          key={currentCasino.id}
          casino={currentCasino}
          onJoined={setMembership}
          onCasinoChanged={() => getCasinoBySlug(currentCasino.slug).then((c) => c && setCasino(c))}
        />
      )}

      {/* Tab content — bottom bar (below) drives which tab is active */}
      {showTabs && (
        <div>
          {activeTab === "games" && (
            <GamesLobby
              casino={currentCasino}
              balance={membership?.balance ?? 0}
              games={casinoGames}
              isPlayable={(g) => PLAYABLE_GAME_IDS.has(g.game_type_id)}
              onPlay={handlePlayGame}
              onBack={() => navigate("/")}
              canAdmin={canManageMembers}
              codeCopied={codeCopied}
              onCopyCode={copyJoinCode}
              lastSpinAt={membership?.last_daily_spin_at}
              isOwner={isOwner}
              onLeave={handleLeave}
            />
          )}
          {canViewMembers && activeTab === "members" && (
            <div className="space-y-4">
              {canManageMembers && (
                <div className="flex gap-1 border-b border-border overflow-x-auto overflow-y-hidden">
                  {(["members", "requests"] as const)
                    .filter((view) => view === "members" || showRequests)
                    .map((view) => (
                      <button
                        key={view}
                        type="button"
                        onClick={() => setMembersView(view)}
                        className={`flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium border-b-2 transition-colors -mb-px whitespace-nowrap ${
                          membersView === view
                            ? "border-primary text-foreground"
                            : "border-transparent text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {view === "members" ? "Members" : "Requests"}
                        {view === "requests" && pendingJoinCount > 0 && (
                          <span className="rounded-full bg-red-500 px-1.5 text-[0.65rem] font-bold leading-4 text-white">
                            {pendingJoinCount}
                          </span>
                        )}
                      </button>
                    ))}
                </div>
              )}
              {canManageMembers && membersView === "requests" ? (
                <JoinRequestsPanel
                  casinoId={currentCasino.id}
                  pendingCount={pendingJoinCount}
                  onCountChange={setPendingJoinCount}
                  onAccepted={() => {
                    getCasinoMembers(currentCasino.id).then(setMembers);
                    getCasinoBySlug(currentCasino.slug).then((c) => c && setCasino(c));
                  }}
                />
              ) : (
                <MembersTab
                  members={members}
                  loading={membersLoading}
                  casinoOwnerId={currentCasino.owner_id}
                  notes={memberNotes}
                  onSelectMember={setSelectedMember}
                />
              )}
            </div>
          )}
          {canViewMembers && activeTab === "stats" && (
            <StatsTab casinoId={currentCasino.id} casinoGames={casinoGames} gameTypes={gameTypes} />
          )}
          {activeTab === "trades" && (
            <ChipLedgerPanel
              casinoId={currentCasino.id}
              showUserColumn={canViewMembers}
              canManage={canManageMembers}
              onPendingChange={canManageMembers ? setPendingRequestCount : undefined}
            />
          )}
          {canManageMembers && activeTab === "settings" && (
            <SettingsTab
              casinoId={currentCasino.id}
              isOwner={isOwner}
              onClubDeleted={handleClubDeleted}
              casino={currentCasino}
              casinoGames={casinoGames}
              managedGameTypes={gameTypes.filter((g) => MANAGED_GAME_IDS.includes(g.id))}
              onCreate={async (typeId, customName, minBet, maxBet, settings) => {
                const newGame = await createGame(currentCasino.id, typeId, customName, minBet, maxBet, settings);
                setCasinoGames((prev) => [...prev, newGame]);
              }}
              onUpdate={async (id, customName, minBet, maxBet, settings) => {
                const updated = await updateGame(id, customName, minBet, maxBet, settings);
                setCasinoGames((prev) => prev.map((g) => (g.id === id ? updated : g)));
              }}
              onDelete={async (id) => {
                await deleteGame(id);
                setCasinoGames((prev) => prev.filter((g) => g.id !== id));
              }}
              onToggleFeatured={async (id, featured) => {
                const updated = await setGameFeatured(id, featured);
                setCasinoGames((prev) => prev.map((g) => (g.id === id ? updated : g)));
              }}
              onDetailsSaved={(description, theme, rules) => {
                setCasino({ ...currentCasino, description, theme, rules });
              }}
            />
          )}
        </div>
      )}

      {showTabs && (
        <CasinoBottomNav
          activeTab={activeTab}
          onChange={setActiveTab}
          tabs={canManageMembers ? ADMIN_TABS : isAgent ? AGENT_TABS : MEMBER_TABS}
          badges={{
            trades: canManageMembers && pendingRequestCount > 0,
            members: canManageMembers && pendingJoinCount > 0,
          }}
        />
      )}


      {/* Member popup */}
      {selectedMember && currentCasino && (
        <Modal onClose={() => setSelectedMember(null)} size="md">
          <MemberPopup
            member={selectedMember}
            casinoId={currentCasino.id}
            casinoOwnerId={currentCasino.owner_id}
            isCreator={isOwner}
            canManage={canManageMembers}
            agents={members.filter((m) => m.role === "agent")}
            allMembers={members}
            onClose={() => setSelectedMember(null)}
            onGiveChips={handleGiveChips}
            onRemoveChips={handleRemoveChips}
            onRoleChange={handleRoleChange}
            onTransferOwnership={handleTransferOwnership}
            onRemoveMember={handleRemoveMember}
            currentUserId={user?.id ?? null}
            onAssignAgent={handleAssignAgent}
            getMemberProfitLoss={getMemberProfitLoss}
            note={memberNotes[selectedMember.user_id] ?? ""}
            onSaveNote={handleSaveNote}
          />
        </Modal>
      )}
    </div>
  );
}

const ADMIN_TABS: { id: OwnerTab; label: string; icon: React.ElementType }[] = [
  { id: "games", label: "Games", icon: Gamepad2 },
  { id: "members", label: "Members", icon: Users },
  { id: "stats", label: "Stats", icon: BarChart2 },
  { id: "trades", label: "Trades", icon: ArrowLeftRight },
  { id: "settings", label: "Settings", icon: Settings },
];

const MEMBER_TABS: { id: OwnerTab; label: string; icon: React.ElementType }[] = [
  { id: "games", label: "Games", icon: Gamepad2 },
  { id: "trades", label: "Trades", icon: ArrowLeftRight },
];

// Agents get read-only Members/Stats/Trades, scoped server-side to their
// downline — no Games (they don't play through this role) and no Settings.
const AGENT_TABS: { id: OwnerTab; label: string; icon: React.ElementType }[] = [
  { id: "members", label: "Members", icon: Users },
  { id: "stats", label: "Stats", icon: BarChart2 },
  { id: "trades", label: "Trades", icon: ArrowLeftRight },
];

// Casino-scoped tab bar, styled to match the homepage's persistent BottomNav
// (see components/BottomNav.tsx) but driving in-page tab state instead of routes.
function CasinoBottomNav({
  activeTab,
  onChange,
  tabs,
  badges = {},
}: {
  activeTab: OwnerTab;
  onChange: (tab: OwnerTab) => void;
  tabs: { id: OwnerTab; label: string; icon: React.ElementType }[];
  badges?: Partial<Record<OwnerTab, boolean>>;
}) {
  const items = tabs;

  return (
    <>
      <nav className="md:hidden fixed inset-x-0 bottom-0 z-40 flex bg-card/90 backdrop-blur-xl border-t border-border pt-2.5 pb-3.5 px-1">
        {items.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className={cn(
                "flex flex-1 flex-col items-center gap-1 text-[10.5px] font-semibold transition-colors",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground/80",
              )}
            >
              <TabIcon icon={Icon} active={active} dot={!!badges[id]} dotLabel={DOT_LABELS[id]} />
              {label}
            </button>
          );
        })}
      </nav>

      <div className="hidden md:flex fixed inset-x-0 bottom-5 z-40 justify-center pointer-events-none">
        <nav className="pointer-events-auto flex justify-center gap-2 rounded-full border border-border bg-card/90 backdrop-blur-xl py-3 px-5 shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
          {items.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChange(id)}
                className={cn(
                  "flex flex-col items-center gap-1 px-3.5 text-[10.5px] font-semibold transition-colors",
                  active ? "text-foreground" : "text-muted-foreground hover:text-foreground/80",
                )}
              >
                <TabIcon icon={Icon} active={active} dot={!!badges[id]} dotLabel={DOT_LABELS[id]} />
                {label}
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}

const DOT_LABELS: Partial<Record<OwnerTab, string>> = {
  trades: "Pending chip requests",
  members: "Pending join requests",
};

function TabIcon({ icon: Icon, active, dot, dotLabel }: { icon: React.ElementType; active: boolean; dot: boolean; dotLabel?: string }) {
  return (
    <span className="relative">
      <Icon className={cn("h-[21px] w-[21px]", active && "text-primary")} strokeWidth={2} />
      {dot && (
        <span
          aria-label={dotLabel}
          className="absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-card"
        />
      )}
    </span>
  );
}

// One row of a settings menu: an icon, a title and a line of detail, leading
// to its own page.
function SettingsLink({
  icon: Icon,
  title,
  description,
  status,
  onClick,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  /** On/off pill for a feature that can be switched off. */
  status?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-foreground/30"
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-semibold">
          {title}
          {status !== undefined && (
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                status ? "bg-emerald-500/15 text-emerald-400" : "bg-muted text-muted-foreground"
              )}
            >
              {status ? "On" : "Off"}
            </span>
          )}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

type SettingsView =
  | "menu"
  | "general"
  | "games"
  | "appearance"
  | "special"
  | "special:dailySpin"
  | "special:recentWins"
  | "special:leaderboard";

type GameModalState =
  | { mode: "create"; gameType: GameType }
  | { mode: "edit"; game: CasinoGame }
  | null;

function SettingsTab({
  casinoId: _casinoId,
  isOwner,
  onClubDeleted,
  casino,
  casinoGames,
  managedGameTypes,
  onCreate,
  onUpdate,
  onDelete,
  onToggleFeatured,
  onDetailsSaved,
}: {
  casinoId: string;
  isOwner: boolean;
  onClubDeleted: () => void;
  casino: Casino;
  casinoGames: CasinoGame[];
  managedGameTypes: GameType[];
  onCreate: (
    typeId: string,
    customName: string,
    minBet: number,
    maxBet: number,
    settings: Record<string, unknown>
  ) => Promise<void>;
  onUpdate: (
    id: string,
    customName: string,
    minBet: number,
    maxBet: number,
    settings: Record<string, unknown>
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onToggleFeatured: (id: string, featured: boolean) => Promise<void>;
  onDetailsSaved: (description: string, theme: CasinoTheme, rules: string | null) => void;
}) {
  const [view, setView] = useState<SettingsView>("menu");
  const { setCasino } = useCasinoStore();
  const [gameModal, setGameModal] = useState<GameModalState>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [description, setDescription] = useState(casino.description ?? "");
  const [primaryColor, setPrimaryColor] = useState(casino.theme.primaryColor);
  const [backgroundUrl, setBackgroundUrl] = useState(casino.theme.backgroundUrl ?? "");
  const [rules, setRules] = useState(casino.rules ?? "");
  const [detailsSaving, setDetailsSaving] = useState(false);
  const [detailsMessage, setDetailsMessage] = useState<string | null>(null);

  function countForType(typeId: string) {
    return casinoGames.filter((g) => g.game_type_id === typeId).length;
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await onDelete(id);
    } finally {
      setDeletingId(null);
    }
  }

  async function handleToggleFeatured(id: string, featured: boolean) {
    setTogglingId(id);
    try {
      await onToggleFeatured(id, featured);
    } finally {
      setTogglingId(null);
    }
  }

  async function handleSaveDetails() {
    setDetailsSaving(true);
    setDetailsMessage(null);
    try {
      const theme: CasinoTheme = { ...casino.theme, primaryColor, backgroundUrl: backgroundUrl || null };
      const trimmedRules = rules.trim() || null;
      await supabase
        .from("casinos")
        .update({ description, theme, rules: trimmedRules })
        .eq("id", casino.id);
      onDetailsSaved(description, theme, trimmedRules);
      setDetailsMessage("Saved!");
      setTimeout(() => setDetailsMessage(null), 2000);
    } catch (err) {
      setDetailsMessage(err instanceof Error ? err.message : "Save failed");
    } finally {
      setDetailsSaving(false);
    }
  }

  if (view === "menu") {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <SettingsLink
          icon={SlidersHorizontal}
          title="General"
          description={isOwner ? "Private or open club, delete club." : "Private or open club."}
          onClick={() => setView("general")}
        />
        <SettingsLink
          icon={Gamepad2}
          title="Games"
          description="Add, edit, and configure game instances."
          onClick={() => setView("games")}
        />
        <SettingsLink
          icon={Palette}
          title="Club Appearance"
          description="Description, cover image, colors, lobby banners and house rules."
          onClick={() => setView("appearance")}
        />
        <SettingsLink
          icon={Sparkles}
          title="Special Features"
          description="Daily spin, recent wins and leaderboard."
          onClick={() => setView("special")}
        />
      </div>
    );
  }

  // Sub-pages of Special Features go back to that menu, not the top one.
  const inSpecial = view.startsWith("special:");
  const saveSettings = (settings: Casino["settings"]) => setCasino({ ...casino, settings });

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => setView(inSpecial ? "special" : "menu")}
        className="flex items-center gap-1 font-semibold text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ChevronLeft className="h-4 w-4" />
        {inSpecial ? "Back to Special Features" : "Back to settings"}
      </button>

      {view === "general" && (
        <div className="space-y-6">
          <GeneralPanel
            casino={casino}
            onSaved={(is_private) => setCasino({ ...casino, is_private })}
          />
          {isOwner && <DeleteClubPanel casino={casino} onDeleted={onClubDeleted} />}
        </div>
      )}

      {view === "games" && (
      <div className="space-y-3">
        <div>
          <h3 className="font-semibold text-base">Available Games</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Up to 5 instances per game type.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {managedGameTypes.map((gt) => {
            const count = countForType(gt.id);
            const atMax = count >= 5;
            const instances = casinoGames.filter((g) => g.game_type_id === gt.id);
            const playable = PLAYABLE_GAME_IDS.has(gt.id);
            const art = GAME_ART[gt.id];

            return (
              <div key={gt.id} className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="flex items-center gap-3 p-3">
                  {art && (
                    <div className="h-10 w-10 rounded-lg overflow-hidden shrink-0 border border-border">
                      <img src={art} alt="" className="h-full w-full object-cover" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="font-semibold text-sm">{gt.name}</p>
                      {!playable && (
                        <span className="text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-full">
                          soon
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{count}/5 active</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={atMax}
                    onClick={() => setGameModal({ mode: "create", gameType: gt })}
                    className="shrink-0 text-xs h-7 px-2.5"
                  >
                    + Add
                  </Button>
                </div>

                {instances.length > 0 && (
                  <div className="px-3 pb-3 space-y-2 border-t border-border pt-2">
                    {instances.map((inst, idx) => (
                      <div
                        key={inst.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-2"
                      >
                        <span className="text-sm min-w-0 truncate">
                          <span className="text-muted-foreground mr-1.5">#{idx + 1}</span>
                          {inst.custom_name}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={togglingId === inst.id}
                            onClick={() => handleToggleFeatured(inst.id, !inst.is_featured)}
                            aria-label={inst.is_featured ? `Unfeature ${inst.custom_name}` : `Feature ${inst.custom_name}`}
                            aria-pressed={inst.is_featured}
                            title={inst.is_featured ? "Featured — shown in the lobby's Featured Games" : "Not featured"}
                            className={cn(
                              "p-2 rounded-md transition-colors disabled:opacity-40",
                              inst.is_featured
                                ? "text-amber-400 hover:text-amber-300 hover:bg-background"
                                : "text-muted-foreground hover:text-foreground hover:bg-background"
                            )}
                          >
                            <Star className={cn("h-4 w-4", inst.is_featured && "fill-current")} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setGameModal({ mode: "edit", game: inst })}
                            aria-label={`Edit ${inst.custom_name}`}
                            className="p-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-background transition-colors"
                          >
                            <Settings className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === inst.id}
                            onClick={() => handleDelete(inst.id)}
                            aria-label={`Delete ${inst.custom_name}`}
                            className="p-2 rounded-md text-muted-foreground hover:text-destructive hover:bg-background transition-colors disabled:opacity-40"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      )}

      {view === "special" && (
        <div className="space-y-3">
          <div>
            <h3 className="text-base font-semibold">Special Features</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">Extras in your lobby, each with its own settings.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SettingsLink
              icon={Sparkles}
              title="Daily Spin"
              description="Free prize wheel: prizes, odds and cooldown."
              status={resolveDailySpin(casino.settings?.specialFeatures?.dailySpin).enabled}
              onClick={() => setView("special:dailySpin")}
            />
            <SettingsLink
              icon={Trophy}
              title="Recent Wins"
              description="Biggest wins strip: minimum win and dates."
              status={resolveRecentWins(casino.settings?.specialFeatures?.recentWins).enabled}
              onClick={() => setView("special:recentWins")}
            />
            <SettingsLink
              icon={Crown}
              title="Leaderboard"
              description="Player ranking: metric, period and who is listed."
              status={resolveLeaderboard(casino.settings?.specialFeatures?.leaderboard).enabled}
              onClick={() => setView("special:leaderboard")}
            />
          </div>
        </div>
      )}

      {/* Each save keeps the in-memory casino in step with what was written, so
          the lobby and the On/Off pills above reflect it straight away. */}
      {view === "special:dailySpin" && <SpecialFeaturesPanel casino={casino} onSaved={saveSettings} />}
      {view === "special:recentWins" && <RecentWinsPanel casino={casino} onSaved={saveSettings} />}
      {view === "special:leaderboard" && <LeaderboardPanel casino={casino} onSaved={saveSettings} />}

      {gameModal && (
        <Modal onClose={() => setGameModal(null)} size="md">
          <GameSettingsModal
            title={gameModal.mode === "create" ? `Add ${gameModal.gameType.name}` : `Edit ${gameModal.game.custom_name}`}
            imageUrl={GAME_ART[gameModal.mode === "create" ? gameModal.gameType.id : gameModal.game.game_type_id]}
            gameTypeId={gameModal.mode === "create" ? gameModal.gameType.id : gameModal.game.game_type_id}
            initialName={gameModal.mode === "create" ? gameModal.gameType.name : gameModal.game.custom_name}
            initialMinBet={gameModal.mode === "create" ? gameModal.gameType.min_bet : gameModal.game.min_bet}
            initialMaxBet={gameModal.mode === "create" ? gameModal.gameType.max_bet : gameModal.game.max_bet}
            initialSettings={gameModal.mode === "create" ? {} : gameModal.game.settings}
            onSave={async (name, minBet, maxBet, settings) => {
              if (gameModal.mode === "create") {
                await onCreate(gameModal.gameType.id, name, minBet, maxBet, settings);
              } else {
                await onUpdate(gameModal.game.id, name, minBet, maxBet, settings);
              }
              setGameModal(null);
            }}
            onClose={() => setGameModal(null)}
          />
        </Modal>
      )}

      {view === "appearance" && (
      <div className="space-y-3">
        <h3 className="font-semibold text-base">Club Appearance</h3>
        <div className="rounded-xl border border-border p-4 space-y-4">
          <div>
            <Label>Description</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe your casino..."
              maxLength={200}
              className="mt-1"
            />
          </div>
          <div>
            <Label>Cover Image</Label>
            <p className="text-xs text-muted-foreground mb-2 mt-0.5">
              Shown on the homepage, in search, and on this page.
            </p>
            <CoverPicker value={backgroundUrl} onChange={setBackgroundUrl} />
          </div>
          <div>
            <Label>Primary Color</Label>
            <div className="flex items-center gap-3 mt-1">
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-10 w-16 cursor-pointer rounded border"
              />
              <span className="text-sm text-muted-foreground font-mono">{primaryColor}</span>
            </div>
          </div>
          <div>
            <Label>Club Rules</Label>
            <p className="text-xs text-muted-foreground mb-1.5 mt-0.5">
              Shown to players from the House Rules button in the lobby.
            </p>
            <Textarea
              value={rules}
              onChange={(e) => setRules(e.target.value)}
              placeholder="e.g. Be respectful, no chip trading outside the club, cash out limits..."
              rows={6}
            />
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={handleSaveDetails} disabled={detailsSaving}>
              {detailsSaving ? "Saving..." : "Save Details"}
            </Button>
            {detailsMessage && (
              <p className="text-sm text-muted-foreground">{detailsMessage}</p>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-border p-4">
          <LobbyBannersPanel
            casino={casino}
            games={casinoGames}
            isPlayable={(g) => PLAYABLE_GAME_IDS.has(g.game_type_id)}
            onSaved={saveSettings}
          />
        </div>
      </div>
      )}
    </div>
  );
}

type TimeseriesRow = { bucket: string; daily_amount: number };
type DateMode = "1d" | "7d" | "30d" | "custom";

function ProfitLossChart({ data }: { data: TimeseriesRow[] }) {
  if (!data.length) {
    return (
      <div className="h-44 flex items-center justify-center text-sm text-muted-foreground">
        No game transactions in this period
      </div>
    );
  }

  let cumulative = 0;
  const points = data.map((d) => {
    cumulative += -d.daily_amount;
    return { date: d.bucket, value: cumulative };
  });

  const W = 600, H = 176;
  const PAD = { top: 16, right: 24, bottom: 36, left: 68 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const values = points.map((p) => p.value);
  const rawMin = Math.min(0, ...values);
  const rawMax = Math.max(0, ...values);
  const pad = (rawMax - rawMin) * 0.08 || 10;
  const minVal = rawMin - pad;
  const maxVal = rawMax + pad;
  const valueRange = maxVal - minVal;

  const xScale = (i: number) =>
    PAD.left + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const yScale = (v: number) =>
    PAD.top + innerH - ((v - minVal) / valueRange) * innerH;

  const zeroY = yScale(0);
  const isProfit = (points[points.length - 1]?.value ?? 0) >= 0;
  const accent = isProfit ? "#22c55e" : "#ef4444";

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xScale(i).toFixed(1)},${yScale(p.value).toFixed(1)}`)
    .join(" ");

  const areaPath =
    linePath +
    ` L${xScale(points.length - 1).toFixed(1)},${zeroY.toFixed(1)}` +
    ` L${xScale(0).toFixed(1)},${zeroY.toFixed(1)} Z`;

  const xLabelCount = Math.min(5, points.length);
  const xLabels = Array.from({ length: xLabelCount }, (_, i) => {
    const idx = xLabelCount === 1 ? 0 : Math.round((i / (xLabelCount - 1)) * (points.length - 1));
    return { i: idx, date: points[idx].date };
  });

  const yTicks = [0, 0.33, 0.67, 1].map((t) => {
    const v = minVal + t * valueRange;
    return { v, y: yScale(v) };
  });

  const fmtDate = (iso: string) => {
    const d = new Date(iso + "T00:00:00Z");
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: H }}>
      <defs>
        <linearGradient id="plFillDash" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity={0.25} />
          <stop offset="100%" stopColor={accent} stopOpacity={0.02} />
        </linearGradient>
        <clipPath id="chartClipDash">
          <rect x={PAD.left} y={PAD.top} width={innerW} height={innerH} />
        </clipPath>
      </defs>

      {yTicks.map(({ y }, i) => (
        <line key={i} x1={PAD.left} y1={y} x2={PAD.left + innerW} y2={y} stroke="currentColor" opacity={0.08} />
      ))}

      <line x1={PAD.left} y1={zeroY} x2={PAD.left + innerW} y2={zeroY} stroke="currentColor" opacity={0.25} strokeDasharray="5 4" />

      <path d={areaPath} fill="url(#plFillDash)" clipPath="url(#chartClipDash)" />
      <path d={linePath} fill="none" stroke={accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" clipPath="url(#chartClipDash)" />

      {points.length <= 30 && points.map((p, i) => (
        <circle key={i} cx={xScale(i)} cy={yScale(p.value)} r={3} fill={accent} />
      ))}

      {yTicks.map(({ v, y }, i) => (
        <text key={i} x={PAD.left - 8} y={y + 4} textAnchor="end" fontSize={11} fill="currentColor" opacity={0.5}>
          {formatChips(Math.round(v))}
        </text>
      ))}

      {xLabels.map(({ i, date }) => (
        <text key={i} x={xScale(i)} y={H - 6} textAnchor="middle" fontSize={11} fill="currentColor" opacity={0.5}>
          {fmtDate(date)}
        </text>
      ))}

      <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={PAD.top + innerH} stroke="currentColor" opacity={0.15} />
    </svg>
  );
}

function StatsTab({
  casinoId,
  casinoGames,
  gameTypes,
}: {
  casinoId: string;
  casinoGames: CasinoGame[];
  gameTypes: GameType[];
}) {
  const [selectedGameTypeId, setSelectedGameTypeId] = useState<string | null>(null);
  const [dateMode, setDateMode] = useState<DateMode>("30d");
  const [fromDate, setFromDate] = useState(daysAgoStr(30));
  const [toDate, setToDate] = useState(todayStr());
  const [playerPl, setPlayerPl] = useState<number | null>(null);
  const [timeseries, setTimeseries] = useState<TimeseriesRow[]>([]);
  const [loading, setLoading] = useState(false);

  const gameTabs = useMemo(() => {
    const seen = new Set<string>();
    const tabs: { id: string; label: string }[] = [];
    for (const g of casinoGames) {
      if (!PLAYABLE_GAME_IDS.has(g.game_type_id) || seen.has(g.game_type_id)) continue;
      seen.add(g.game_type_id);
      tabs.push({ id: g.game_type_id, label: gameTypes.find((t) => t.id === g.game_type_id)?.name ?? g.game_type_id });
    }
    return tabs;
  }, [casinoGames, gameTypes]);

  useEffect(() => {
    const params: Record<string, string | undefined> = { p_casino_id: casinoId };
    if (selectedGameTypeId) params.p_game_type_id = selectedGameTypeId;
    if (dateMode === "custom") {
      params.p_from = new Date(fromDate).toISOString();
      params.p_to = new Date(toDate + "T23:59:59").toISOString();
    } else if (dateMode === "1d") {
      params.p_from = new Date(Date.now() - 1 * 86_400_000).toISOString();
    } else if (dateMode === "7d") {
      params.p_from = new Date(Date.now() - 7 * 86_400_000).toISOString();
    } else if (dateMode === "30d") {
      params.p_from = new Date(Date.now() - 30 * 86_400_000).toISOString();
    }

    setLoading(true);
    Promise.all([
      supabase.rpc("get_casino_stats", params),
      supabase.rpc("get_casino_profit_loss_timeseries", params),
    ]).then(([statsRes, tsRes]) => {
      if (statsRes.data) setPlayerPl(Number(statsRes.data.player_profit_loss));
      if (tsRes.data) setTimeseries(tsRes.data as TimeseriesRow[]);
    }).finally(() => setLoading(false));
  }, [casinoId, dateMode, fromDate, toDate, selectedGameTypeId]);

  const casinoProfit = playerPl !== null ? -playerPl : null;

  const dateModeOptions: { mode: DateMode; label: string }[] = [
    { mode: "1d", label: "1 Day" },
    { mode: "7d", label: "1 Week" },
    { mode: "30d", label: "1 Month" },
    { mode: "custom", label: "Custom" },
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="stats-game" className="text-xs text-muted-foreground uppercase tracking-wide">
          Game
        </label>
        <select
          id="stats-game"
          value={selectedGameTypeId ?? ""}
          onChange={(e) => setSelectedGameTypeId(e.target.value || null)}
          className="flex h-10 w-full sm:w-64 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All Games</option>
          {gameTabs.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap gap-2">
        {dateModeOptions.map(({ mode, label }) => (
          <button
            key={mode}
            type="button"
            onClick={() => setDateMode(mode)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              dateMode === mode ? "bg-primary text-primary-foreground" : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {dateMode === "custom" && (
        <DateRangePicker
          from={fromDate}
          to={toDate}
          onFromChange={setFromDate}
          onToChange={setToDate}
          maxTo={todayStr()}
          minFrom={daysAgoStr(30)}
          maxRangeDays={30}
        />
      )}

      <div className="rounded-xl border border-border p-4">
        <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Casino Profit / Loss</p>
        {loading || casinoProfit === null ? (
          <div className="h-8 w-36 animate-pulse rounded bg-muted" />
        ) : (
          <p className={`text-2xl font-bold tabular-nums font-mono ${casinoProfit >= 0 ? "text-green-500" : "text-red-500"}`}>
            {casinoProfit >= 0 ? "+" : ""}{formatChips(casinoProfit)} chips
          </p>
        )}
      </div>

      <div className="rounded-xl border border-border overflow-hidden">
        {loading ? (
          <div className="h-44 flex items-center justify-center text-sm text-muted-foreground">Loading...</div>
        ) : (
          <ProfitLossChart data={timeseries} />
        )}
      </div>
    </div>
  );
}

function MembersTab({
  members,
  loading,
  casinoOwnerId,
  notes,
  onSelectMember,
}: {
  members: CasinoMemberWithProfile[];
  loading: boolean;
  casinoOwnerId: string;
  notes: Record<string, string>;
  onSelectMember: (member: CasinoMemberWithProfile) => void;
}) {
  if (loading)
    return <p className="text-muted-foreground text-sm">Loading members...</p>;

  if (members.length === 0)
    return <p className="text-muted-foreground text-sm">No members yet.</p>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {members.length} player{members.length === 1 ? "" : "s"} in this casino
      </p>
      <div className={`rounded-2xl ${GLASS} ${CARD_GLOW} overflow-hidden`}>
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="text-left px-5 py-3.5 font-semibold text-[0.72rem] uppercase tracking-wide text-muted-foreground border-b border-white/10">Player</th>
              <th className="text-left px-5 py-3.5 font-semibold text-[0.72rem] uppercase tracking-wide text-muted-foreground border-b border-white/10 hidden sm:table-cell">Role</th>
              <th className="text-right px-5 py-3.5 font-semibold text-[0.72rem] uppercase tracking-wide text-muted-foreground border-b border-white/10">Balance</th>
              <th className="text-right px-5 py-3.5 font-semibold text-[0.72rem] uppercase tracking-wide text-muted-foreground border-b border-white/10 hidden sm:table-cell">Joined</th>
              <th className="w-8 border-b border-white/10" />
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const role = displayRole(m, casinoOwnerId);
              const username = m.profile?.username ?? "Unknown";
              const note = notes[m.user_id];
              return (
                <tr
                  key={m.id}
                  onClick={() => onSelectMember(m)}
                  className="border-b border-white/[0.06] last:border-0 hover:bg-white/[0.045] transition-colors cursor-pointer"
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]"
                        style={{ background: avatarGradient(username) }}
                      >
                        {initialsOf(username)}
                      </div>
                      <div className="min-w-0">
                        <span className="font-semibold">{username}</span>
                        {note && (
                          <p className="text-xs text-muted-foreground truncate" title={note}>
                            {notePreview(note)}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 hidden sm:table-cell">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${roleBadgeClass(role)}`}>
                      {role}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{formatChips(m.balance)}</td>
                  <td className="px-5 py-3 text-right text-muted-foreground hidden sm:table-cell">
                    {new Date(m.joined_at).toLocaleDateString()}
                  </td>
                  <td className="px-5 py-3 pr-5 text-right text-muted-foreground">
                    <ChevronRight className="h-4 w-4 ml-auto" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type StatPeriod = "all" | "30d" | "7d" | "custom";

const NOTE_MAX = 200;
const NOTE_PREVIEW = 15;

/** First NOTE_PREVIEW characters of a note, ellipsised when it runs longer. */
function notePreview(note: string) {
  const chars = Array.from(note);
  return chars.length > NOTE_PREVIEW ? chars.slice(0, NOTE_PREVIEW).join("") + "…" : note;
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}
function daysAgoStr(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function MemberPopup({
  member,
  casinoId,
  casinoOwnerId,
  isCreator,
  canManage,
  agents,
  allMembers,
  onClose,
  onGiveChips,
  onRemoveChips,
  onRoleChange,
  onTransferOwnership,
  onRemoveMember,
  currentUserId,
  onAssignAgent,
  getMemberProfitLoss,
  note,
  onSaveNote,
}: {
  member: CasinoMemberWithProfile;
  casinoId: string;
  casinoOwnerId: string;
  isCreator: boolean;
  canManage: boolean;
  agents: CasinoMemberWithProfile[];
  allMembers: CasinoMemberWithProfile[];
  onClose: () => void;
  onGiveChips: (userId: string, amount: number) => Promise<void>;
  onRemoveChips: (userId: string, amount: number) => Promise<void>;
  onRoleChange: (userId: string, newRole: "member" | "admin" | "agent") => Promise<void>;
  onTransferOwnership: (userId: string) => Promise<void>;
  onRemoveMember: (userId: string) => Promise<void>;
  currentUserId: string | null;
  onAssignAgent: (userId: string, agentUserId: string | null) => Promise<void>;
  getMemberProfitLoss: (casinoId: string, userId: string, from?: Date, to?: Date) => Promise<number>;
  note: string;
  onSaveNote: (userId: string, note: string) => Promise<void>;
}) {
  const [profitLoss, setProfitLoss] = useState<number | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [period, setPeriod] = useState<StatPeriod>("all");
  const [customFrom, setCustomFrom] = useState(daysAgoStr(30));
  const [customTo, setCustomTo] = useState(todayStr());

  const [chipAmount, setChipAmount] = useState("");
  const [giving, setGiving] = useState(false);
  const [giveError, setGiveError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [changingRole, setChangingRole] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [confirmingTransfer, setConfirmingTransfer] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [removingMember, setRemovingMember] = useState(false);
  const [removeMemberError, setRemoveMemberError] = useState<string | null>(null);
  const [assigningAgent, setAssigningAgent] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [viewingDownline, setViewingDownline] = useState(false);
  const [noteDraft, setNoteDraft] = useState(note);
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  // Re-sync the draft when switching to another member or the saved note changes.
  useEffect(() => setNoteDraft(note), [member.user_id, note]);

  async function handleSaveNote() {
    setSavingNote(true);
    setNoteError(null);
    try {
      await onSaveNote(member.user_id, noteDraft);
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : "Failed to save note");
    } finally {
      setSavingNote(false);
    }
  }

  const role = displayRole(member, casinoOwnerId);
  const isCreatorMember = member.user_id === casinoOwnerId;
  // Mirrors remove_member: never the owner or yourself, and only the owner
  // can remove an admin.
  const canRemoveMember =
    canManage &&
    !isCreatorMember &&
    member.user_id !== currentUserId &&
    (isCreator || member.role !== "admin");
  const currentAgent = agents.find((a) => a.user_id === member.agent_id);
  const downline = allMembers.filter((m) => m.agent_id === member.user_id);

  async function handleAssignAgent(agentUserId: string | null) {
    setAssigning(true);
    setAssignError(null);
    try {
      await onAssignAgent(member.user_id, agentUserId);
      setAssigningAgent(false);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : "Failed to assign agent");
    } finally {
      setAssigning(false);
    }
  }

  useEffect(() => {
    let from: Date | undefined;
    let to: Date | undefined;
    if (period === "7d") from = new Date(Date.now() - 7 * 86_400_000);
    else if (period === "30d") from = new Date(Date.now() - 30 * 86_400_000);
    else if (period === "custom") {
      if (customFrom) from = new Date(customFrom);
      if (customTo) to = new Date(customTo + "T23:59:59");
    }

    setStatsLoading(true);
    setProfitLoss(null);
    getMemberProfitLoss(casinoId, member.user_id, from, to)
      .then(setProfitLoss)
      .catch(() => setProfitLoss(null))
      .finally(() => setStatsLoading(false));
  }, [casinoId, member.user_id, period, customFrom, customTo]);

  async function handleGive() {
    const amount = parseFloat(chipAmount);
    if (!amount || amount <= 0) { setGiveError("Enter a positive amount"); return; }
    setGiving(true);
    setGiveError(null);
    setRemoveError(null);
    try {
      await onGiveChips(member.user_id, amount);
      setChipAmount("");
    } catch (err) {
      setGiveError(err instanceof Error ? err.message : "Failed to give chips");
    } finally {
      setGiving(false);
    }
  }

  async function handleRemove() {
    const amount = parseFloat(chipAmount);
    if (!amount || amount <= 0) { setRemoveError("Enter a positive amount"); return; }
    setRemoving(true);
    setRemoveError(null);
    setGiveError(null);
    try {
      await onRemoveChips(member.user_id, amount);
      setChipAmount("");
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : "Failed to remove chips");
    } finally {
      setRemoving(false);
    }
  }

  async function handleRoleChange(newRole: "member" | "admin" | "agent") {
    setChangingRole(true);
    setRoleError(null);
    try {
      await onRoleChange(member.user_id, newRole);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : "Failed to change role");
    } finally {
      setChangingRole(false);
    }
  }

  async function handleConfirmTransfer() {
    setTransferring(true);
    setTransferError(null);
    try {
      await onTransferOwnership(member.user_id);
      setConfirmingTransfer(false);
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : "Failed to transfer ownership");
    } finally {
      setTransferring(false);
    }
  }

  async function handleConfirmRemoveMember() {
    setRemovingMember(true);
    setRemoveMemberError(null);
    try {
      await onRemoveMember(member.user_id);
    } catch (err) {
      setRemoveMemberError(err instanceof Error ? err.message : "Failed to remove member");
      setRemovingMember(false);
    }
  }

  const profitPositive = profitLoss !== null && profitLoss >= 0;
  const profitDisplay = statsLoading
    ? "..."
    : profitLoss === null
    ? "—"
    : `${profitPositive ? "+" : ""}${formatChips(profitLoss)}`;

  const PERIODS: { id: StatPeriod; label: string }[] = [
    { id: "all", label: "All time" },
    { id: "30d", label: "30d" },
    { id: "7d", label: "7d" },
    { id: "custom", label: "Custom" },
  ];

  const username = member.profile?.username ?? "Unknown";

  return (
    <>
    <div className={`rounded-2xl ${GLASS} ${CARD_GLOW} overflow-hidden`}>
      <div className="flex items-start justify-between p-5 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div
            className="h-11 w-11 rounded-full flex items-center justify-center text-white font-bold text-base select-none shrink-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]"
            style={{ background: avatarGradient(username) }}
          >
            {initialsOf(username)}
          </div>
          <div>
            <p className="font-semibold text-base leading-tight">
              {username}
            </p>
            <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold mt-0.5 capitalize ${roleBadgeClass(role)}`}>
              {role}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground transition-colors rounded-lg p-1"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="p-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-white/5 px-3 py-2.5">
            <p className="text-xs text-muted-foreground mb-0.5">Joined</p>
            <p className="text-sm font-medium">{new Date(member.joined_at).toLocaleDateString()}</p>
          </div>
          <div className="rounded-xl bg-white/5 px-3 py-2.5">
            <p className="text-xs text-muted-foreground mb-0.5">Last played</p>
            <p className="text-sm font-medium">
              {member.last_played_at
                ? new Date(member.last_played_at).toLocaleDateString()
                : "Never"}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2.5">
          <p className="text-xs text-muted-foreground">Current balance</p>
          <p className="text-sm font-medium font-mono">{formatChips(member.balance)} chips</p>
        </div>

        <div className="rounded-xl border border-white/10 px-3 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs text-muted-foreground font-medium">Profit / Loss</p>
            <div className="flex gap-1">
              {PERIODS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPeriod(id)}
                  className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                    period === id
                      ? "bg-primary text-primary-foreground"
                      : "bg-white/[0.06] text-muted-foreground hover:bg-white/10 hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {period === "custom" && (
            <div className="pt-1">
              <DateRangePicker
                from={customFrom}
                to={customTo}
                onFromChange={setCustomFrom}
                onToChange={setCustomTo}
                maxTo={todayStr()}
              />
            </div>
          )}

          <p className={`text-xl font-bold font-mono tabular-nums ${
            statsLoading || profitLoss === null
              ? "text-muted-foreground"
              : profitPositive
              ? "text-green-500"
              : "text-red-500"
          }`}>
            {profitDisplay}
          </p>
        </div>

        {isCreator && !isCreatorMember && (
          <div>
            <p className="text-xs text-muted-foreground mb-2">Role</p>
            <div className="flex gap-2">
              {(["member", "admin", "agent"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  disabled={member.role === r || changingRole}
                  onClick={() => handleRoleChange(r)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                    member.role === r
                      ? r === "admin"
                        ? "bg-amber-500/20 text-amber-600 dark:text-amber-400 cursor-default"
                        : r === "agent"
                        ? "bg-sky-500/20 text-sky-600 dark:text-sky-400 cursor-default"
                        : "bg-white/10 text-foreground cursor-default"
                      : "bg-white/5 text-muted-foreground hover:bg-white/10 hover:text-foreground disabled:opacity-50"
                  }`}
                >
                  {r}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setConfirmingTransfer(true)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
              >
                Make owner
              </button>
            </div>
            {roleError && <p className="text-xs text-destructive mt-1">{roleError}</p>}
          </div>
        )}

        {canManage && !isCreatorMember && member.role !== "agent" && (
          <div>
            <p className="text-xs text-muted-foreground mb-2">Agent</p>
            <div className="flex items-center gap-2 flex-wrap">
              {currentAgent ? (
                <>
                  <span className="text-sm font-medium">
                    Reports to {currentAgent.profile?.username ?? "Unknown"}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => setAssigningAgent(true)}>
                    Change
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setAssigningAgent(true)}>
                  Assign agent
                </Button>
              )}
            </div>
          </div>
        )}

        {canManage && member.role === "agent" && (
          <div>
            <p className="text-xs text-muted-foreground mb-2">Downline</p>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium">
                {downline.length} member{downline.length === 1 ? "" : "s"}
              </span>
              <Button size="sm" variant="outline" onClick={() => setViewingDownline(true)}>
                View downline
              </Button>
            </div>
          </div>
        )}

        {canManage && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs text-muted-foreground">Admin note</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {noteDraft.length}/{NOTE_MAX}
              </p>
            </div>
            <Textarea
              value={noteDraft}
              maxLength={NOTE_MAX}
              rows={3}
              placeholder="Only owner and admins can see this"
              onChange={(e) => setNoteDraft(e.target.value)}
              className="resize-none text-sm"
            />
            <div className="flex items-center justify-end gap-2 mt-2">
              {noteError && <p className="text-xs text-destructive mr-auto">{noteError}</p>}
              <Button
                size="sm"
                variant="outline"
                onClick={handleSaveNote}
                disabled={savingNote || noteDraft.trim() === note}
              >
                {savingNote ? "Saving…" : "Save note"}
              </Button>
            </div>
          </div>
        )}

        {canManage && (
          <div>
            <p className="text-xs text-muted-foreground mb-2">Give or remove chips</p>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                placeholder="Amount"
                value={chipAmount}
                onChange={(e) => setChipAmount(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleGive()}
                className="w-32 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <Button size="sm" onClick={handleGive} disabled={giving || removing} className={CTA_GRADIENT}>
                {giving ? "Sending…" : "Give"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={handleRemove}
                disabled={giving || removing}
                className="text-destructive border-destructive/40 hover:bg-destructive/10"
              >
                {removing ? "Removing…" : "Remove"}
              </Button>
            </div>
            {giveError && <p className="text-xs text-destructive mt-1">{giveError}</p>}
            {removeError && <p className="text-xs text-destructive mt-1">{removeError}</p>}
          </div>
        )}

        {canRemoveMember && (
          <div className="pt-3 border-t border-white/10">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setConfirmingRemove(true)}
              className="w-full text-destructive border-destructive/40 hover:bg-destructive/10"
            >
              <UserMinus className="h-4 w-4 mr-1.5" />
              Remove from club
            </Button>
          </div>
        )}
      </div>
    </div>

    {confirmingTransfer && (
      <Modal onClose={() => (transferring ? undefined : setConfirmingTransfer(false))} size="md">
        <div className={`rounded-2xl ${GLASS} ${CARD_GLOW} p-5 space-y-4`}>
          <div>
            <p className="font-semibold text-base">Transfer ownership?</p>
            <p className="text-sm text-muted-foreground mt-1">
              {username} will become the new owner of this casino.
              You will remain an admin instead.
            </p>
          </div>
          {transferError && <p className="text-xs text-destructive">{transferError}</p>}
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setConfirmingTransfer(false)}
              disabled={transferring}
            >
              Cancel
            </Button>
            <Button size="sm" onClick={handleConfirmTransfer} disabled={transferring}>
              {transferring ? "Transferring…" : "Yes, transfer ownership"}
            </Button>
          </div>
        </div>
      </Modal>
    )}

    {confirmingRemove && (
      <Modal onClose={() => (removingMember ? undefined : setConfirmingRemove(false))} size="md">
        <div className={`rounded-2xl ${GLASS} ${CARD_GLOW} p-5 space-y-4`}>
          <div>
            <p className="font-semibold text-base">Remove {username}?</p>
            <p className="text-sm text-muted-foreground mt-1">
              {username} will lose access to this club right away. They can ask to
              join again later, and their balance of {formatChips(member.balance)} chips
              is kept if they come back.
            </p>
          </div>
          {removeMemberError && <p className="text-xs text-destructive">{removeMemberError}</p>}
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setConfirmingRemove(false)}
              disabled={removingMember}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleConfirmRemoveMember}
              disabled={removingMember}
            >
              {removingMember ? "Removing…" : "Yes, remove"}
            </Button>
          </div>
        </div>
      </Modal>
    )}

    {assigningAgent && (
      <Modal onClose={() => (assigning ? undefined : setAssigningAgent(false))} size="md">
        <div className={`rounded-2xl ${GLASS} ${CARD_GLOW} p-5 space-y-4`}>
          <div>
            <p className="font-semibold text-base">Assign agent</p>
            <p className="text-sm text-muted-foreground mt-1">
              Choose which agent {username} reports to.
            </p>
          </div>
          {assignError && <p className="text-xs text-destructive">{assignError}</p>}
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {agents.length === 0 && (
              <p className="text-sm text-muted-foreground">No agents in this casino yet.</p>
            )}
            {agents.map((a) => (
              <button
                key={a.user_id}
                type="button"
                disabled={assigning}
                onClick={() => handleAssignAgent(a.user_id)}
                className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors ${
                  member.agent_id === a.user_id
                    ? "bg-primary/15 text-primary"
                    : "bg-white/5 hover:bg-white/10"
                }`}
              >
                {a.profile?.username ?? "Unknown"}
              </button>
            ))}
            {member.agent_id && (
              <button
                type="button"
                disabled={assigning}
                onClick={() => handleAssignAgent(null)}
                className="w-full rounded-lg px-3 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors"
              >
                Unassign
              </button>
            )}
          </div>
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => setAssigningAgent(false)} disabled={assigning}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    )}

    {viewingDownline && (
      <Modal onClose={() => setViewingDownline(false)} size="md">
        <div className={`rounded-2xl ${GLASS} ${CARD_GLOW} p-5 space-y-4`}>
          <div>
            <p className="font-semibold text-base">{username}'s downline</p>
            <p className="text-sm text-muted-foreground mt-1">
              {downline.length} member{downline.length === 1 ? "" : "s"} reporting to this agent.
            </p>
          </div>
          <div className="space-y-1.5 max-h-80 overflow-y-auto">
            {downline.length === 0 && (
              <p className="text-sm text-muted-foreground">No members assigned to this agent yet.</p>
            )}
            {downline.map((m) => {
              const dUsername = m.profile?.username ?? "Unknown";
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 rounded-lg bg-white/5 px-3 py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="h-7 w-7 rounded-full flex items-center justify-center text-[0.65rem] font-bold text-white shrink-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]"
                      style={{ background: avatarGradient(dUsername) }}
                    >
                      {initialsOf(dUsername)}
                    </div>
                    <span className="text-sm font-medium truncate">{dUsername}</span>
                  </div>
                  <span className="text-sm font-mono tabular-nums text-muted-foreground shrink-0">
                    {formatChips(m.balance)}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => setViewingDownline(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    )}
    </>
  );
}
