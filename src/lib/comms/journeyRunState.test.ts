import { describe, expect, it } from "vitest";
import { journeyRetryState, shouldContinueJourneyRun } from "../../../supabase/functions/_shared/comms-journey-run-state";

describe("journey run state", () => {
  it("continues after a non-empty batch so later patients are processed", () => {
    expect(shouldContinueJourneyRun(50)).toBe(true);
    expect(shouldContinueJourneyRun(1)).toBe(true);
  });

  it("stops the immediate chain after an empty pass", () => {
    expect(shouldContinueJourneyRun(0)).toBe(false);
  });

  it("schedules the first two failed sends again after five minutes", () => {
    const now = Date.parse("2026-12-15T04:00:00.000Z");
    expect(journeyRetryState(0, now)).toEqual({ retries: 1, terminal: false, nextActionAt: "2026-12-15T04:05:00.000Z" });
    expect(journeyRetryState(1, now)).toEqual({ retries: 2, terminal: false, nextActionAt: "2026-12-15T04:05:00.000Z" });
  });

  it("marks the third failed send terminal instead of retrying forever", () => {
    expect(journeyRetryState(2, Date.parse("2026-12-15T04:00:00.000Z"))).toEqual({ retries: 3, terminal: true, nextActionAt: null });
  });
});
