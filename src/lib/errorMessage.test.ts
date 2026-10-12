import { describe, it, expect } from "vitest";
import { errorMessage } from "./utils";

describe("errorMessage", () => {
  it("reads the message of an Error", () => {
    expect(errorMessage(new Error("boom"), "fallback")).toBe("boom");
  });

  it("reads the message of a plain object (Supabase errors)", () => {
    expect(errorMessage({ message: "Wrong club code" }, "fallback")).toBe("Wrong club code");
  });

  it("falls back when the message is not a string", () => {
    expect(errorMessage({ message: 42 }, "fallback")).toBe("fallback");
  });

  it("falls back for null", () => {
    expect(errorMessage(null, "fallback")).toBe("fallback");
  });

  it("falls back for a string", () => {
    expect(errorMessage("oops", "fallback")).toBe("fallback");
  });
});
