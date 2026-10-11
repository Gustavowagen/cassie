import { describe, it, expect } from "vitest";
import { notificationMessage } from "./notifications";

describe("notificationMessage", () => {
  it("formats a request-created notification for an admin", () => {
    expect(
      notificationMessage({
        type: "chip_request_created",
        payload: { request_id: "r1", amount: 500, requester_username: "nora" },
      })
    ).toBe("nora requested 500.0000 chips");
  });

  it("falls back to 'A member' when the requester username is missing", () => {
    expect(
      notificationMessage({ type: "chip_request_created", payload: { request_id: "r1", amount: 500 } })
    ).toBe("A member requested 500.0000 chips");
  });

  it("formats an accepted notification for the requester", () => {
    expect(
      notificationMessage({ type: "chip_request_accepted", payload: { request_id: "r1", amount: 250 } })
    ).toBe("Your request for 250.0000 chips was accepted");
  });

  it("formats a denied notification for the requester", () => {
    expect(
      notificationMessage({ type: "chip_request_denied", payload: { request_id: "r1", amount: 250 } })
    ).toBe("Your request for 250.0000 chips was denied");
  });

  it("formats a join request for an admin", () => {
    expect(
      notificationMessage({ type: "join_request_created", payload: { request_id: "j1", requester_username: "nora" } })
    ).toBe("nora asked to join");
  });

  it("falls back to 'Someone' when the join requester has no username", () => {
    expect(notificationMessage({ type: "join_request_created", payload: { request_id: "j1" } })).toBe(
      "Someone asked to join"
    );
  });

  it("formats join accepted and declined for the requester", () => {
    expect(notificationMessage({ type: "join_request_accepted", payload: { request_id: "j1" } })).toBe(
      "Your request to join was accepted"
    );
    expect(notificationMessage({ type: "join_request_denied", payload: { request_id: "j1" } })).toBe(
      "Your request to join was declined"
    );
  });

  it("never mentions chips in a join notification", () => {
    for (const type of ["join_request_created", "join_request_accepted", "join_request_denied"] as const) {
      expect(notificationMessage({ type, payload: { request_id: "j1" } })).not.toMatch(/chips|NaN|undefined/);
    }
  });

  it("falls back to a generic line for an unknown type", () => {
    expect(notificationMessage({ type: "something_new", payload: { request_id: "x" } })).toBe("New notification");
  });
});
