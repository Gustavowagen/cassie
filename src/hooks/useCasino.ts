import { supabase } from "../lib/supabase";
import type { Casino, CasinoMember, CasinoMemberWithProfile, ChipTransaction } from "../types";
import { slugify } from "../lib/utils";

export interface PlatformStats {
  casinoCount: number;
  playerCount: number;
}

/** Mirrors the casinos_owner_limit trigger (migration 071), which is the real gate. */
export const MAX_OWNED_CLUBS = 5;

export function useCasino() {
  async function countOwnedCasinos(): Promise<number> {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return 0;
    const { count, error } = await supabase
      .from("casinos")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", user.id);
    if (error) throw error;
    return count ?? 0;
  }


  async function createCasino(data: {
    name: string;
    description: string;
    backgroundUrl?: string;
  }): Promise<Casino> {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");

    const slug = slugify(data.name);
    const { data: casino, error } = await supabase
      .from("casinos")
      .insert({
        name: data.name,
        slug,
        description: data.description,
        owner_id: user.id,
        settings: {
          startingBalance: 10000,
          allowPublicJoin: true,
          maxMembers: 500,
        },
        theme: {
          primaryColor: "#7c3aed",
          backgroundUrl: data.backgroundUrl ?? null,
        },
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return casino as Casino;
  }

  async function joinCasino(casinoId: string): Promise<CasinoMember> {
    const { data, error } = await supabase.rpc("join_casino", {
      p_casino_id: casinoId,
    });
    if (error) throw error;
    return data as CasinoMember;
  }

  async function listCasinos(limit?: number): Promise<Casino[]> {
    let query = supabase
      .from("casinos")
      .select("*")
      .eq("is_active", true)
      .order("created_at", { ascending: false });
    if (limit) query = query.limit(limit);
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as Casino[];
  }

  // Paginated, searchable list of casinos the user hasn't joined yet — used by
  // the /browse page so we never pull the whole casinos table client-side.
  async function listJoinableCasinos(params: {
    userId: string;
    search?: string;
    offset: number;
    limit: number;
  }): Promise<{ casinos: Casino[]; hasMore: boolean }> {
    const { userId, search, offset, limit } = params;

    const { data: memberRows, error: memberError } = await supabase
      .from("casino_members")
      .select("casino_id")
      .eq("user_id", userId);
    if (memberError) throw memberError;
    const joinedIds = (memberRows ?? []).map((r: any) => r.casino_id);

    let query = supabase
      .from("casinos")
      .select("*")
      .eq("is_active", true);

    if (joinedIds.length > 0) {
      query = query.not("id", "in", `(${joinedIds.join(",")})`);
    }

    const term = search?.trim();
    if (term) {
      // Double-quote the value per PostgREST filter syntax so commas/parens
      // in the search term don't get parsed as `.or()` delimiters.
      const escaped = term.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      query = query.or(
        `name.ilike."%${escaped}%",join_code.ilike."%${escaped}%"`
      );
    }

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const casinos = (data ?? []) as Casino[];
    return { casinos, hasMore: casinos.length === limit };
  }

  async function getCasinoBySlug(slug: string): Promise<Casino | null> {
    const { data } = await supabase
      .from("casinos")
      .select("*")
      .eq("slug", slug)
      .single();
    return (data as Casino) ?? null;
  }

  async function listMyCasinos(userId: string): Promise<Casino[]> {
    const { data, error } = await supabase
      .from("casino_members")
      .select("casino:casinos(*)")
      .eq("user_id", userId)
      .order("joined_at", { ascending: false });
    if (error) throw error;
    return (data ?? [])
      .map((row: any) => row.casino)
      .filter((c): c is Casino => c !== null);
  }

  async function getCasinoMembers(
    casinoId: string
  ): Promise<CasinoMemberWithProfile[]> {
    const { data, error } = await supabase.rpc("get_casino_members", {
      p_casino_id: casinoId,
    });
    if (error) throw error;
    return (data ?? []) as CasinoMemberWithProfile[];
  }

  /** Admin notes keyed by user_id. RLS returns nothing for non-admins. */
  async function getMemberNotes(casinoId: string): Promise<Record<string, string>> {
    const { data, error } = await supabase
      .from("member_notes")
      .select("user_id, note")
      .eq("casino_id", casinoId);
    if (error) throw error;
    return Object.fromEntries((data ?? []).map((r) => [r.user_id, r.note]));
  }

  /** Saves a member's note; a blank note deletes it. */
  async function setMemberNote(casinoId: string, userId: string, note: string) {
    const trimmed = note.trim();
    if (!trimmed) {
      const { error } = await supabase
        .from("member_notes")
        .delete()
        .eq("casino_id", casinoId)
        .eq("user_id", userId);
      if (error) throw error;
      return;
    }
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("member_notes").upsert({
      casino_id: casinoId,
      user_id: userId,
      note: trimmed,
      updated_by: user?.id ?? null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  }

  async function giveChips(casinoId: string, targetUserId: string, amount: number) {
    const { error } = await supabase.rpc("give_chips", {
      p_casino_id: casinoId,
      p_target_user_id: targetUserId,
      p_amount: amount,
    });
    if (error) throw error;
  }

  async function removeChips(casinoId: string, targetUserId: string, amount: number) {
    const { error } = await supabase.rpc("remove_chips", {
      p_casino_id: casinoId,
      p_target_user_id: targetUserId,
      p_amount: amount,
    });
    if (error) throw error;
  }

  async function setMemberRole(casinoId: string, targetUserId: string, newRole: "member" | "admin" | "agent") {
    const { error } = await supabase.rpc("set_member_role", {
      p_casino_id: casinoId,
      p_target_user_id: targetUserId,
      p_new_role: newRole,
    });
    if (error) throw error;
  }

  async function assignMemberAgent(casinoId: string, targetUserId: string, agentUserId: string | null) {
    const { error } = await supabase.rpc("assign_member_agent", {
      p_casino_id: casinoId,
      p_target_user_id: targetUserId,
      p_agent_user_id: agentUserId,
    });
    if (error) throw error;
  }

  async function transferOwnership(casinoId: string, newOwnerId: string) {
    const { error } = await supabase.rpc("transfer_casino_ownership", {
      p_casino_id: casinoId,
      p_new_owner_id: newOwnerId,
    });
    if (error) throw error;
  }

  // Migration 067. Removal is not a ban — the user can rejoin or re-request,
  // and gets back the balance they had when they left.
  async function leaveCasino(casinoId: string) {
    const { error } = await supabase.rpc("leave_casino", { p_casino_id: casinoId });
    if (error) throw error;
  }

  async function removeMember(casinoId: string, userId: string) {
    const { error } = await supabase.rpc("remove_member", {
      p_casino_id: casinoId,
      p_target_user_id: userId,
    });
    if (error) throw error;
  }

  async function deleteCasino(casinoId: string, confirmName: string) {
    const { error } = await supabase.rpc("delete_casino", {
      p_casino_id: casinoId,
      p_confirm_name: confirmName,
    });
    if (error) throw error;
  }

  async function getMemberProfitLoss(
    casinoId: string,
    userId: string,
    from?: Date,
    to?: Date,
  ): Promise<number> {
    const { data, error } = await supabase.rpc("get_member_profit_loss", {
      p_casino_id: casinoId,
      p_user_id: userId,
      p_from: from?.toISOString() ?? null,
      p_to: to?.toISOString() ?? null,
    });
    if (error) throw error;
    return data as number;
  }

  async function listChipTransactions(
    casinoId: string,
    from: Date,
    to: Date,
  ): Promise<ChipTransaction[]> {
    const { data, error } = await supabase.rpc("list_chip_transactions", {
      p_casino_id: casinoId,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
    });
    if (error) throw error;
    return (data ?? []) as ChipTransaction[];
  }

  async function getPlatformStats(): Promise<PlatformStats> {
    const [casinos, profiles] = await Promise.all([
      supabase
        .from("casinos")
        .select("*", { count: "exact", head: true })
        .eq("is_active", true),
      supabase.from("profiles").select("*", { count: "exact", head: true }),
    ]);
    if (casinos.error) throw casinos.error;
    if (profiles.error) throw profiles.error;
    return {
      casinoCount: casinos.count ?? 0,
      playerCount: profiles.count ?? 0,
    };
  }

  // Distinct members who played a game here in the past 7 days (migration 057).
  async function getWeeklyPlayerCount(casinoId: string): Promise<number> {
    const { data, error } = await supabase.rpc("weekly_active_players", {
      p_casino_id: casinoId,
    });
    if (error) throw error;
    return data ?? 0;
  }

  return {
    createCasino,
    countOwnedCasinos,
    joinCasino,
    listCasinos,
    listJoinableCasinos,
    listMyCasinos,
    getCasinoBySlug,
    getCasinoMembers,
    getMemberNotes,
    setMemberNote,
    giveChips,
    removeChips,
    setMemberRole,
    assignMemberAgent,
    transferOwnership,
    leaveCasino,
    removeMember,
    deleteCasino,
    getMemberProfitLoss,
    listChipTransactions,
    getPlatformStats,
    getWeeklyPlayerCount,
  };
}
