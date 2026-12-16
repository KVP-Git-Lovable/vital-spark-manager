import { describe, expect, it } from "vitest";
import {
  MAX_RETRY_ATTEMPTS,
  RATE_LIMITED,
  RETRY_COOLDOWN_MS,
  RETRY_JITTER_MS,
  classifyRetryOutcome,
  earliestRetryAt,
  inCooldown,
  isRateLimitFailure,
  nextAttemptAt,
  retryDelayMs,
  spreadSchedule,
} from "./journeyRetry";

const HOUR = 60 * 60 * 1000;
const at = (iso: string) => new Date(iso);
const NOW = at("2026-12-16T10:00:00.000Z");

describe("retryDelayMs", () => {
  it("walks 24, 48 then 72 hours", () => {
    expect(retryDelayMs(1)).toBe(24 * HOUR);
    expect(retryDelayMs(2)).toBe(48 * HOUR);
    expect(retryDelayMs(3)).toBe(72 * HOUR);
  });

  it("clamps either end rather than reading off the array", () => {
    expect(retryDelayMs(0)).toBe(24 * HOUR);
    expect(retryDelayMs(-5)).toBe(24 * HOUR);
    expect(retryDelayMs(99)).toBe(72 * HOUR);
  });
});

describe("earliestRetryAt", () => {
  it("is 24 hours after the failure", () => {
    expect(earliestRetryAt(at("2026-12-16T09:00:00Z"), NOW).toISOString()).toBe(
      "2026-12-17T09:00:00.000Z",
    );
  });

  it("never returns a moment in the past", () => {
    // Failed three days ago: the cooldown expired long before now, but a send
    // cannot be scheduled backwards.
    expect(earliestRetryAt(at("2026-12-13T09:00:00Z"), NOW).toISOString()).toBe(
      NOW.toISOString(),
    );
  });

  it("falls back to now when the failure time is missing or unreadable", () => {
    // The dangerous alternative is NaN -> epoch, which would read as "the
    // cooldown expired in 1970" and let the send straight through.
    expect(earliestRetryAt(null, NOW).toISOString()).toBe(NOW.toISOString());
    expect(earliestRetryAt(undefined, NOW).toISOString()).toBe(
      NOW.toISOString(),
    );
    expect(earliestRetryAt("not a date", NOW).toISOString()).toBe(
      NOW.toISOString(),
    );
  });

  it("accepts an ISO string as readily as a Date", () => {
    expect(earliestRetryAt("2026-12-16T09:00:00Z", NOW).toISOString()).toBe(
      "2026-12-17T09:00:00.000Z",
    );
  });
});

describe("inCooldown", () => {
  it("is true inside Meta's 24 hours", () => {
    expect(inCooldown(at("2026-12-16T09:59:00Z"), NOW)).toBe(true);
    expect(
      inCooldown(new Date(NOW.getTime() - RETRY_COOLDOWN_MS + 1000), NOW),
    ).toBe(true);
  });

  it("is false once 24 hours have passed", () => {
    expect(inCooldown(new Date(NOW.getTime() - RETRY_COOLDOWN_MS), NOW)).toBe(
      false,
    );
    expect(inCooldown(at("2026-12-10T09:00:00Z"), NOW)).toBe(false);
  });

  it("treats an unknown failure time as not waiting", () => {
    expect(inCooldown(null, NOW)).toBe(false);
    expect(inCooldown("rubbish", NOW)).toBe(false);
  });
});

describe("spreadSchedule", () => {
  it("returns nothing for an empty queue", () => {
    expect(spreadSchedule(NOW, 0, 4 * HOUR)).toEqual([]);
    expect(spreadSchedule(NOW, -3, 4 * HOUR)).toEqual([]);
  });

  it("sends a single contact straight away rather than at the end of the window", () => {
    const [only] = spreadSchedule(NOW, 1, 4 * HOUR);
    expect(only.toISOString()).toBe(NOW.toISOString());
  });

  it("puts the first at the start and the last at the end of the window", () => {
    const slots = spreadSchedule(NOW, 5, 4 * HOUR);
    expect(slots).toHaveLength(5);
    expect(slots[0].toISOString()).toBe(NOW.toISOString());
    expect(slots[4].getTime() - NOW.getTime()).toBe(4 * HOUR);
  });

  it("spaces them evenly", () => {
    const slots = spreadSchedule(NOW, 5, 4 * HOUR);
    const gaps = slots.slice(1).map((s, i) => s.getTime() - slots[i].getTime());
    expect(new Set(gaps).size).toBe(1);
    expect(gaps[0]).toBe(HOUR);
  });

  it("stacks them on one moment when the window is zero or negative", () => {
    for (const slot of spreadSchedule(NOW, 3, 0))
      expect(slot.toISOString()).toBe(NOW.toISOString());
    for (const slot of spreadSchedule(NOW, 3, -HOUR))
      expect(slot.toISOString()).toBe(NOW.toISOString());
  });
});

describe("nextAttemptAt", () => {
  const mid = () => 0.5; // no jitter

  it("stops once the ladder is exhausted", () => {
    expect(nextAttemptAt(MAX_RETRY_ATTEMPTS, NOW, mid)).toBeNull();
    expect(nextAttemptAt(MAX_RETRY_ATTEMPTS + 4, NOW, mid)).toBeNull();
  });

  it("schedules attempt 2 at 48 hours and attempt 3 at 72", () => {
    expect(nextAttemptAt(1, NOW, mid)!.getTime() - NOW.getTime()).toBe(
      48 * HOUR,
    );
    expect(nextAttemptAt(2, NOW, mid)!.getTime() - NOW.getTime()).toBe(
      72 * HOUR,
    );
  });

  it("spreads attempts so a failed batch does not come due in one burst", () => {
    const earliest = nextAttemptAt(1, NOW, () => 0)!.getTime() - NOW.getTime();
    const latest = nextAttemptAt(1, NOW, () => 1)!.getTime() - NOW.getTime();
    expect(earliest).toBe(48 * HOUR - RETRY_JITTER_MS);
    expect(latest).toBe(48 * HOUR + RETRY_JITTER_MS);
    expect(latest).toBeGreaterThan(earliest);
  });

  it("never lets negative jitter breach Meta's 24 hours", () => {
    // The floor only bites if the ladder's first rung is ever lowered to within
    // the jitter of the cooldown; assert it holds across the whole ladder.
    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
      const next = nextAttemptAt(attempt, NOW, () => 0);
      if (next)
        expect(next.getTime() - NOW.getTime()).toBeGreaterThanOrEqual(
          RETRY_COOLDOWN_MS,
        );
    }
  });

  describe("when the gateway was merely busy", () => {
    it("comes back in minutes, not days", () => {
      expect(
        nextAttemptAt(1, NOW, mid, RATE_LIMITED)!.getTime() - NOW.getTime(),
      ).toBe(2 * 60 * 1000);
      expect(
        nextAttemptAt(2, NOW, mid, RATE_LIMITED)!.getTime() - NOW.getTime(),
      ).toBe(5 * 60 * 1000);
    });

    it("keeps backing off further each time", () => {
      const gaps = [1, 2, 3, 4].map(
        (a) =>
          nextAttemptAt(a, NOW, mid, RATE_LIMITED)!.getTime() - NOW.getTime(),
      );
      expect(gaps).toEqual([2, 5, 10, 20].map((m) => m * 60 * 1000));
    });

    it("keeps offering a slot instead of exhausting the patient's three attempts", () => {
      // Being throttled is the clinic's own gateway being busy. If it consumed
      // attempts, a run of throttles would strand patients Meta never refused.
      expect(
        nextAttemptAt(MAX_RETRY_ATTEMPTS, NOW, mid, RATE_LIMITED),
      ).not.toBeNull();
      expect(
        nextAttemptAt(99, NOW, mid, RATE_LIMITED)!.getTime() - NOW.getTime(),
      ).toBe(20 * 60 * 1000);
    });
  });
});

describe("isRateLimitFailure", () => {
  it("recognises the throttling codes", () => {
    expect(isRateLimitFailure("429", null)).toBe(true);
    expect(isRateLimitFailure("63018", null)).toBe(true);
    expect(isRateLimitFailure("63038", null)).toBe(true);
  });

  it("recognises it from the message when no code came back", () => {
    expect(isRateLimitFailure(null, "Rate limit exceeded for trace abc")).toBe(
      true,
    );
    expect(isRateLimitFailure(null, "429 Too Many Requests")).toBe(true);
  });

  it("does not mistake a Meta refusal for throttling", () => {
    expect(isRateLimitFailure("63049", "Message blocked by Meta")).toBe(false);
    expect(isRateLimitFailure(null, null)).toBe(false);
    expect(isRateLimitFailure("63024", "Template paused")).toBe(false);
  });
});

describe("classifyRetryOutcome", () => {
  it("sends count as sent", () => {
    expect(classifyRetryOutcome({ accepted: true })).toBe("sent");
  });

  it("nothing-to-do counts as cancelled, not failed", () => {
    expect(classifyRetryOutcome({ skipped: true })).toBe("cancelled");
  });

  it("stops for good when the person has opted out", () => {
    expect(classifyRetryOutcome({ errorCode: "63050" })).toBe("cancelled");
    expect(classifyRetryOutcome({ errorCode: "21610" })).toBe("cancelled");
  });

  it("puts an opt-out ahead of every other rule", () => {
    // Even dressed as something retryable, an opt-out must never be resent.
    expect(
      classifyRetryOutcome({
        errorCode: "63050",
        errorMessage: "rate limit exceeded",
      }),
    ).toBe("cancelled");
  });

  it("retries a Meta refusal", () => {
    expect(classifyRetryOutcome({ errorCode: "63049" })).toBe("retry");
  });

  it("retries a throttled send", () => {
    expect(classifyRetryOutcome({ errorCode: "429" })).toBe("retry");
    expect(
      classifyRetryOutcome({
        errorCode: null,
        errorMessage: "Rate limit exceeded",
      }),
    ).toBe("retry");
  });

  it("gives up on codes the ladder cannot fix", () => {
    // 63024 is a paused template and 63032 a banned account: both are about the
    // clinic's own sender, so waiting 24 hours changes nothing.
    expect(classifyRetryOutcome({ errorCode: "63024" })).toBe("failed");
    expect(classifyRetryOutcome({ errorCode: "63032" })).toBe("failed");
    expect(classifyRetryOutcome({ errorCode: "whatever" })).toBe("failed");
    expect(classifyRetryOutcome({})).toBe("failed");
  });

  it("does not let a throttled row migrate onto the 24-hour ladder", () => {
    expect(classifyRetryOutcome({ errorCode: "63049" }, RATE_LIMITED)).toBe(
      "failed",
    );
  });

  it("still lets a throttled row be throttled again", () => {
    expect(classifyRetryOutcome({ errorCode: "429" }, RATE_LIMITED)).toBe(
      "retry",
    );
  });

  it("prefers an acceptance over any error detail that came with it", () => {
    expect(classifyRetryOutcome({ accepted: true, errorCode: "63049" })).toBe(
      "sent",
    );
  });
});
