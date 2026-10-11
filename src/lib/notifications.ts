import { formatChips } from "./utils";
import type { AppNotification, NotificationType } from "../types";

export function notificationMessage(n: { type: NotificationType | string; payload: AppNotification["payload"] }): string {
  switch (n.type) {
    case "chip_request_created":
      return `${n.payload.requester_username ?? "A member"} requested ${formatChips(n.payload.amount ?? 0)} chips`;
    case "chip_request_accepted":
      return `Your request for ${formatChips(n.payload.amount ?? 0)} chips was accepted`;
    case "chip_request_denied":
      return `Your request for ${formatChips(n.payload.amount ?? 0)} chips was denied`;
    case "join_request_created":
      return `${n.payload.requester_username ?? "Someone"} asked to join`;
    case "join_request_accepted":
      return "Your request to join was accepted";
    case "join_request_denied":
      return "Your request to join was declined";
    default:
      return "New notification";
  }
}
