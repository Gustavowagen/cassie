import { describe, it, expect } from "vitest";
import {
  redWinChance,
  winChance,
  offeredMultiplier,
  startRound,
  addStake,
  pull,
  payoutFor,
  sanitize,
  PULLS,
  KO,
  HOUSE_EDGE,
  type RoundState,
  type Side,
} from "./engine";

function round(pulls: Side[], stakes: RoundState["stakes"] = []): RoundState {
  return { pulls, done: 0, pos: 0, stakes, status: "active" };
}

describe("redWinChance", () => {
  it("is an even split from the centre at the start", () => {
    expect(redWinChance(PULLS, 0)).toBe(0.5);
  });
  it("is mirror-symmetric", () => {
    for (let left = 0; left <= PULLS; left++) {
      for (let pos = -KO; pos <= KO; pos++) {
        // Only positions reachable after PULLS - left one-step moves.
        if ((PULLS - left - pos) % 2 !== 0) continue;
        expect(redWinChance(left, pos) + redWinChance(left, -pos)).toBeCloseTo(1, 12);
      }
    }
  });
  it("is decided at a knockout and at the final pull", () => {
    expect(redWinChance(4, KO)).toBe(1);
    expect(redWinChance(4, -KO)).toBe(0);
    expect(redWinChance(0, 1)).toBe(1);
    expect(redWinChance(0, -3)).toBe(0);
  });
  it("matches a brute-force enumeration of every pull sequence", () => {
    let redWins = 0;
    for (let mask = 0; mask < 2 ** PULLS; mask++) {
      let pos = 0;
      for (let i = 0; i < PULLS; i++) {
        pos += mask & (1 << i) ? 1 : -1;
        if (Math.abs(pos) >= KO) break;
      }
      if (pos > 0) redWins++;
    }
    expect(redWinChance(PULLS, 0)).toBe(redWins / 2 ** PULLS);
  });
});

describe("offeredMultiplier", () => {
  it("opens at 0.97 / 0.5 = 1.94x on both sides", () => {
    expect(offeredMultiplier("red", PULLS, 0)).toBe(1.94);
    expect(offeredMultiplier("blue", PULLS, 0)).toBe(1.94);
  });
  it("is never more generous than the house edge allows", () => {
    for (let left = 1; left <= PULLS; left++) {
      for (let pos = -KO + 1; pos < KO; pos++) {
        for (const side of ["red", "blue"] as const) {
          const m = offeredMultiplier(side, left, pos);
          if (m !== null) expect(m * winChance(side, left, pos)).toBeLessThanOrEqual(1 - HOUSE_EDGE + 1e-12);
        }
      }
    }
  });
  it("is withdrawn once a side can no longer lose or win", () => {
    // 1 pull left, Red 2 up: Red can't lose, Blue can't win.
    expect(offeredMultiplier("red", 1, 2)).toBeNull();
    expect(offeredMultiplier("blue", 1, 2)).toBeNull();
  });
});

describe("rounds", () => {
  it("startRound places the opening stake at 1.94x before any pull", () => {
    const s = startRound({ side: "blue", amount: 100, rng: () => 0.1 });
    expect(s.pulls).toHaveLength(PULLS);
    expect(s.stakes).toEqual([{ side: "blue", amount: 100, multiplier: 1.94, atPull: 0 }]);
    expect(s.status).toBe("active");
  });

  it("ends early on a knockout and pays the winning side's stakes only", () => {
    let s = round(Array(PULLS).fill("red"), [
      { side: "red", amount: 100, multiplier: 1.94, atPull: 0 },
      { side: "blue", amount: 50, multiplier: 1.94, atPull: 0 },
    ]);
    for (let i = 0; i < KO; i++) s = pull(s);
    expect(s.status).toBe("complete");
    expect(s.done).toBe(KO);
    expect(s.winner).toBe("red");
    expect(s.knockout).toBe(true);
    expect(s.payout).toBe(194);
  });

  it("goes the full distance and pays nothing when every stake is on the loser", () => {
    const pulls: Side[] = ["red", "blue", "red", "blue", "red", "blue", "red", "blue", "blue"];
    let s = round(pulls, [{ side: "red", amount: 100, multiplier: 1.94, atPull: 0 }]);
    for (let i = 0; i < PULLS; i++) s = pull(s);
    expect(s.status).toBe("complete");
    expect(s.pos).toBe(-1);
    expect(s.winner).toBe("blue");
    expect(s.knockout).toBe(false);
    expect(s.payout).toBe(0);
  });

  it("ends the moment the leader can no longer be caught", () => {
    // Red is 3 up after pull 7 with 2 to go: Blue can't recover.
    const pulls: Side[] = ["red", "blue", "red", "blue", "red", "red", "red", "blue", "blue"];
    let s = round(pulls, [{ side: "red", amount: 10, multiplier: 1.94, atPull: 0 }]);
    for (let i = 0; i < 6; i++) s = pull(s);
    expect(s.status).toBe("active");
    s = pull(s);
    expect(s.status).toBe("complete");
    expect(s.done).toBe(7);
    expect(s.winner).toBe("red");
    expect(s.clinched).toBe(true);
    expect(s.knockout).toBe(false);
    expect(s.payout).toBe(19.4);
  });

  it("never changes the winner by stopping early, and never stops undecided", () => {
    for (let mask = 0; mask < 2 ** PULLS; mask++) {
      const pulls: Side[] = Array.from({ length: PULLS }, (_, i) => (mask & (1 << i) ? "red" : "blue"));
      // The winner if every pull were played out (knockout still ends it).
      let pos = 0;
      for (const p of pulls) {
        pos += p === "red" ? 1 : -1;
        if (Math.abs(pos) >= KO) break;
      }
      const fullWinner: Side = pos > 0 ? "red" : "blue";

      let s = round(pulls);
      while (s.status === "active") {
        const chance = redWinChance(PULLS - s.done, s.pos);
        expect(chance).toBeGreaterThan(0);
        expect(chance).toBeLessThan(1);
        s = pull(s);
      }
      expect(s.winner).toBe(fullWinner);
      expect(s.clinched && s.knockout).toBe(false);
      if (s.done === PULLS && !s.knockout) expect(s.clinched).toBe(false);
    }
  });

  it("locks each stake at the odds of the moment it was placed", () => {
    let s = round(["blue", "blue", "red", "red", "red", "red", "red", "red", "red"]);
    s = pull(pull(s)); // Blue 2 up
    s = addStake(s, "red", 10);
    const m = s.stakes[0].multiplier;
    expect(m).toBe(offeredMultiplier("red", PULLS - 2, -2));
    expect(m).toBeGreaterThan(1.94);
    s = pull(s);
    expect(s.stakes[0].multiplier).toBe(m);
  });

  it("refuses stakes and pulls once the round is over", () => {
    let s = round(Array(PULLS).fill("blue"), [{ side: "blue", amount: 1, multiplier: 1.94, atPull: 0 }]);
    for (let i = 0; i < KO; i++) s = pull(s);
    expect(() => pull(s)).toThrow();
    expect(() => addStake(s, "red", 1)).toThrow();
  });

  it("refuses a stake on a side that is already decided", () => {
    let s = round(["red", "red", "red", "red", "blue", "blue", "blue", "blue", "red"]);
    for (let i = 0; i < 8; i++) s = pull(s); // pos 0, 1 left — still open
    expect(() => addStake(s, "red", 1)).not.toThrow();
    s = { ...s, pos: 2 };
    expect(() => addStake(s, "blue", 1)).toThrow();
  });
});

describe("payoutFor", () => {
  it("sums stake x multiplier on the winning side", () => {
    expect(
      payoutFor(
        [
          { side: "red", amount: 100, multiplier: 1.94, atPull: 0 },
          { side: "red", amount: 20, multiplier: 3.5, atPull: 3 },
          { side: "blue", amount: 40, multiplier: 2.2, atPull: 4 },
        ],
        "red",
      ),
    ).toBe(264);
  });
});

describe("sanitize", () => {
  it("never reveals pulls that haven't happened", () => {
    const s = pull(round(["red", "blue", "blue", "red", "red", "red", "red", "red", "red"]));
    const out = sanitize(s, "r1", 500);
    expect(out.history).toEqual(["red"]);
    expect(JSON.stringify(out)).not.toContain("pulls");
  });
  it("withdraws all odds once the round is complete", () => {
    let s = round(Array(PULLS).fill("red"));
    for (let i = 0; i < KO; i++) s = pull(s);
    const out = sanitize(s, "r1", 0);
    expect(out.odds.red.multiplier).toBeNull();
    expect(out.odds.blue.multiplier).toBeNull();
  });
});
