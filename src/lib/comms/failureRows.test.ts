import { describe, expect, it } from "vitest";
import {
  type FailureLog,
  isFailedLog,
  isRateLimited,
  isSuccessfulLog,
  personKeyOf,
  plannedSchedule,
  unresolvedFailures,
} from "./failureRows";

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-12-16T10:00:00.000Z");

const log = (over: Partial<FailureLog> & { id: string }): FailureLog => ({
  patient_id: "pat-1",
  status: "undelivered",
  delivery_status: "undelivered",
  error_code: "63049",
  error_message: "Message blocked by Meta",
  sent_at: "2026-12-15T09:00:00Z",
  ...over,
});

describe("isSuccessfulLog", () => {
  it("accepts a win on either column", () => {
    expect(
      isSuccessfulLog(
        log({ id: "a", status: "delivered", delivery_status: null }),
      ),
    ).toBe(true);
    expect(
      isSuccessfulLog(log({ id: "b", status: null, delivery_status: "read" })),
    ).toBe(true);
  });

  it("ignores case and padding, because Twilio is not consistent", () => {
    expect(
      isSuccessfulLog(
        log({ id: "c", status: " Delivered ", delivery_status: null }),
      ),
    ).toBe(true);
  });

  it("is false for a refusal", () => {
    expect(isSuccessfulLog(log({ id: "d" }))).toBe(false);
  });
});

describe("isFailedLog", () => {
  it("counts undelivered and failed", () => {
    expect(
      isFailedLog(log({ id: "a", status: "failed", delivery_status: null })),
    ).toBe(true);
    expect(
      isFailedLog(
        log({ id: "b", status: null, delivery_status: "undelivered" }),
      ),
    ).toBe(true);
  });

  it("believes the delivery outcome over an optimistic send status", () => {
    // Twilio writes 'sent' first and the refusal arrives later on the same row.
    expect(
      isFailedLog(
        log({ id: "c", status: "sent", delivery_status: "undelivered" }),
      ),
    ).toBe(true);
  });

  it("is false for a plain success", () => {
    expect(
      isFailedLog(
        log({ id: "d", status: "delivered", delivery_status: "delivered" }),
      ),
    ).toBe(false);
  });
});

describe("isRateLimited", () => {
  it("spots the throttling codes and message", () => {
    expect(isRateLimited(log({ id: "a", error_code: "63018" }))).toBe(true);
    expect(isRateLimited(log({ id: "b", error_code: "63038" }))).toBe(true);
    expect(
      isRateLimited(
        log({
          id: "c",
          error_code: null,
          error_message: "Rate limit exceeded",
        }),
      ),
    ).toBe(true);
  });

  it("does not claim a Meta refusal", () => {
    expect(isRateLimited(log({ id: "d" }))).toBe(false);
  });
});

describe("personKeyOf", () => {
  it("groups by patient", () => {
    expect(personKeyOf(log({ id: "a", patient_id: "pat-9" }))).toBe("p:pat-9");
  });

  it("keeps unlinked rows apart instead of merging them", () => {
    const a = personKeyOf(log({ id: "a", patient_id: null }));
    const b = personKeyOf(log({ id: "b", patient_id: null }));
    expect(a).not.toBe(b);
  });
});

describe("unresolvedFailures", () => {
  it("returns one row per patient, the most recent", () => {
    const rows = unresolvedFailures([
      log({ id: "old", sent_at: "2026-12-10T09:00:00Z" }),
      log({ id: "new", sent_at: "2026-12-15T09:00:00Z" }),
      log({ id: "mid", sent_at: "2026-12-12T09:00:00Z" }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["new"]);
  });

  it("drops a patient who was reached later", () => {
    expect(
      unresolvedFailures([
        log({ id: "fail", sent_at: "2026-12-10T09:00:00Z" }),
        log({
          id: "ok",
          status: "delivered",
          delivery_status: "delivered",
          error_code: null,
          sent_at: "2026-12-11T09:00:00Z",
        }),
      ]),
    ).toEqual([]);
  });

  it("drops a patient reached BEFORE the failure too", () => {
    // A failure after a successful delivery is a second send, not somebody the
    // campaign never reached - so they must not appear on a page whose whole
    // purpose is "who still needs contacting".
    expect(
      unresolvedFailures([
        log({
          id: "ok",
          status: "delivered",
          delivery_status: "delivered",
          error_code: null,
          sent_at: "2026-12-11T09:00:00Z",
        }),
        log({ id: "fail", sent_at: "2026-12-12T09:00:00Z" }),
      ]),
    ).toEqual([]);
  });

  it("keeps the row Twilio marked sent but never delivered", () => {
    const rows = unresolvedFailures([
      log({ id: "x", status: "sent", delivery_status: "undelivered" }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["x"]);
  });

  it("keeps different patients apart", () => {
    const rows = unresolvedFailures([
      log({ id: "a", patient_id: "pat-1" }),
      log({ id: "b", patient_id: "pat-2" }),
    ]);
    expect(rows).toHaveLength(2);
  });

  it("one patient's success does not rescue another's failure", () => {
    const rows = unresolvedFailures([
      log({ id: "a", patient_id: "pat-1" }),
      log({
        id: "b",
        patient_id: "pat-2",
        status: "delivered",
        delivery_status: "delivered",
      }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["a"]);
  });

  it("survives an unreadable or missing send time", () => {
    const rows = unresolvedFailures([
      log({ id: "a", sent_at: null }),
      log({ id: "b", sent_at: "2026-12-15T09:00:00Z" }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["b"]);
  });

  it("has nothing to say about an empty log", () => {
    expect(unresolvedFailures([])).toEqual([]);
  });
});

describe("plannedSchedule", () => {
  it("plans nothing for an empty selection", () => {
    expect(plannedSchedule([], 4 * HOUR, NOW)).toEqual([]);
  });

  it("never schedules inside Meta's 24 hours, however short the window", () => {
    // Failed an hour ago: the window would put it now, the cooldown overrules.
    const failed = new Date(NOW.getTime() - HOUR).toISOString();
    const [plan] = plannedSchedule([log({ id: "a", sent_at: failed })], 0, NOW);
    expect(plan.notBefore.getTime()).toBe(
      new Date(failed).getTime() + 24 * HOUR,
    );
  });

  it("spreads contacts whose cooldown has already expired", () => {
    const old = "2026-12-01T09:00:00Z";
    const plans = plannedSchedule(
      [
        log({ id: "a", patient_id: "p1", sent_at: old }),
        log({ id: "b", patient_id: "p2", sent_at: old }),
        log({ id: "c", patient_id: "p3", sent_at: old }),
      ],
      4 * HOUR,
      NOW,
    );
    const offsets = plans.map((p) => p.notBefore.getTime() - NOW.getTime());
    expect(offsets).toEqual([0, 2 * HOUR, 4 * HOUR]);
  });

  it("sends the longest-waiting contact first", () => {
    const plans = plannedSchedule(
      [
        log({
          id: "fresh",
          patient_id: "p1",
          sent_at: new Date(NOW.getTime() - HOUR).toISOString(),
        }),
        log({ id: "stale", patient_id: "p2", sent_at: "2026-12-01T09:00:00Z" }),
      ],
      4 * HOUR,
      NOW,
    );
    expect(plans.map((p) => p.log.id)).toEqual(["stale", "fresh"]);
  });

  it("returns a plan for every contact given", () => {
    const logs = Array.from({ length: 25 }, (_, i) =>
      log({ id: `r${i}`, patient_id: `p${i}` }),
    );
    const plans = plannedSchedule(logs, 6 * HOUR, NOW);
    expect(plans).toHaveLength(25);
    expect(new Set(plans.map((p) => p.log.id)).size).toBe(25);
  });

  it("never plans a send in the past", () => {
    const logs = Array.from({ length: 10 }, (_, i) =>
      log({
        id: `r${i}`,
        patient_id: `p${i}`,
        sent_at: "2026-11-01T09:00:00Z",
      }),
    );
    for (const plan of plannedSchedule(logs, 4 * HOUR, NOW)) {
      expect(plan.notBefore.getTime()).toBeGreaterThanOrEqual(NOW.getTime());
    }
  });

  it("does not mutate the array it was given", () => {
    const logs = [
      log({ id: "b", patient_id: "p2", sent_at: "2026-12-14T09:00:00Z" }),
      log({ id: "a", patient_id: "p1", sent_at: "2026-12-01T09:00:00Z" }),
    ];
    plannedSchedule(logs, HOUR, NOW);
    expect(logs.map((l) => l.id)).toEqual(["b", "a"]);
  });
});
