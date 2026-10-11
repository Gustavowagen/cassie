import { supabase } from "../lib/supabase";
import type { JoinRequest, MyJoinRequest } from "../types";

export function useJoinRequests() {
  async function setCasinoPrivacy(casinoId: string, isPrivate: boolean): Promise<void> {
    const { error } = await supabase.rpc("set_casino_privacy", {
      p_casino_id: casinoId,
      p_is_private: isPrivate,
    });
    if (error) throw error;
  }

  async function requestToJoin(casinoId: string, code: string): Promise<void> {
    const { error } = await supabase.rpc("request_to_join", {
      p_casino_id: casinoId,
      p_code: code,
    });
    if (error) {
      if (error.code === "23505") {
        throw new Error("You already have a pending request");
      }
      throw error;
    }
  }

  async function cancelJoinRequest(requestId: string): Promise<void> {
    const { error } = await supabase.rpc("cancel_join_request", { p_request_id: requestId });
    if (error) throw error;
  }

  async function acceptJoinRequest(requestId: string): Promise<void> {
    const { error } = await supabase.rpc("accept_join_request", { p_request_id: requestId });
    if (error) throw error;
  }

  async function denyJoinRequest(requestId: string): Promise<void> {
    const { error } = await supabase.rpc("deny_join_request", { p_request_id: requestId });
    if (error) throw error;
  }

  async function listJoinRequests(casinoId: string): Promise<JoinRequest[]> {
    const { data, error } = await supabase.rpc("list_join_requests", { p_casino_id: casinoId });
    if (error) throw error;
    return (data ?? []) as JoinRequest[];
  }

  async function getMyJoinRequest(casinoId: string): Promise<MyJoinRequest | null> {
    const { data, error } = await supabase.rpc("get_my_join_request", { p_casino_id: casinoId });
    if (error) throw error;
    const rows = (data ?? []) as MyJoinRequest[];
    return rows[0] ?? null;
  }

  return {
    setCasinoPrivacy,
    requestToJoin,
    cancelJoinRequest,
    acceptJoinRequest,
    denyJoinRequest,
    listJoinRequests,
    getMyJoinRequest,
  };
}
