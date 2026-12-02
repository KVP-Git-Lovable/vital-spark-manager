import { describe, it, expect } from "vitest";
import { rescheduleVerdict, rescheduleWarning, RESCHEDULE_UNKNOWN_MESSAGE } from "./appointmentReschedule";

const SEP_25 = new Date(2026, 8, 25, 12, 45).toISOString();
const OCT_2 = new Date(2026, 9, 2, 12, 45).toISOString();
const OCT_8 = new Date(2026, 9, 8, 12, 45).toISOString();
const BILLED = { hasInvoice: true };

describe("rescheduleVerdict", () => {
  it("asks before writing next week's booking over last week's visit", () => {
    // Tahniya: seen 25 Sep, billed ₹3,000, moved to 2 Oct without a word.
    expect(rescheduleVerdict({ start_time: SEP_25 }, OCT_2, BILLED)).toBe("confirm");
  });

  it("asks when the visit has clinical notes rather than a bill", () => {
    expect(rescheduleVerdict({ start_time: SEP_25 }, OCT_2, { hasProcedure: true })).toBe("confirm");
  });

  it("lets a booking with nothing recorded against it move, which is the ordinary case", () => {
    expect(rescheduleVerdict({ start_time: OCT_2 }, OCT_8, {})).toBe("allow");
  });

  it("asks even before the slot time, because the clinic sees people early", () => {
    // Alister Moras: seen and prescribed at 11:07, and at 11:09 the date on
    // that appointment was moved to November - still an hour before the 12:15
    // it was booked for. The clock said "future booking"; the notes said a
    // consultation had happened.
    const seenEarly = new Date(2026, 9, 1, 12, 15).toISOString(); // later today
    expect(rescheduleVerdict({ start_time: seenEarly }, OCT_8, { hasProcedure: true })).toBe("confirm");
  });

  it("lets the time of a past visit be corrected on its own day", () => {
    const sameDayLater = new Date(2026, 8, 25, 17, 0).toISOString();
    expect(rescheduleVerdict({ start_time: SEP_25 }, sameDayLater, BILLED)).toBe("allow");
  });

  it("lets a past slot nobody turned up to be reused", () => {
    expect(rescheduleVerdict({ start_time: SEP_25 }, OCT_2, {})).toBe("allow");
  });

  it("says nothing when there is no date to judge", () => {
    expect(rescheduleVerdict({ start_time: null }, OCT_2, BILLED)).toBe("allow");
    expect(rescheduleVerdict(null, OCT_2, BILLED)).toBe("allow");
    expect(rescheduleVerdict({ start_time: SEP_25 }, null, BILLED)).toBe("allow");
    expect(rescheduleVerdict({ start_time: "not a date" }, OCT_2, BILLED)).toBe("allow");
  });

  it("takes a Date as readily as a string", () => {
    expect(rescheduleVerdict({ start_time: SEP_25 }, new Date(OCT_2), BILLED)).toBe("confirm");
  });
});

describe("rescheduleWarning", () => {
  it("names what would be lost", () => {
    expect(rescheduleWarning({ hasInvoice: true })).toContain("bill");
    expect(rescheduleWarning({ hasProcedure: true })).toContain("clinical notes");
    expect(rescheduleWarning({ hasInvoice: true, hasProcedure: true })).toContain("bill and clinical notes");
  });
});

/**
 * Sabitha Kadri, the third time this bug has been reported.
 *
 * She was seen and billed 4,200 on 31 October. A month later her next session
 * was booked by editing that same appointment; it moved to 19 December and
 * took the visit with it, leaving a bill on a day she had no appointment.
 *
 * The guard was already written, already tested, and still said "allow" -
 * because the screen reads its two evidence queries before they land, and an
 * empty answer looked exactly like "nothing happened at this visit".
 */
describe("evidence that has not arrived yet", () => {
  const BILLED_VISIT = { start_time: "2026-10-31T05:30:00Z" };
  const ANOTHER_DAY = "2026-12-19T05:30:00Z";

  it("refuses to vouch while the evidence is still loading", () => {
    // The exact shape of the bug: evidence empty because nobody has looked.
    expect(rescheduleVerdict(BILLED_VISIT, ANOTHER_DAY, {}, false)).toBe("unknown");
  });

  it("still says confirm once the bill has landed", () => {
    expect(rescheduleVerdict(BILLED_VISIT, ANOTHER_DAY, { hasInvoice: true }, true)).toBe("confirm");
  });

  it("says allow once the evidence has landed and there is none", () => {
    expect(rescheduleVerdict(BILLED_VISIT, ANOTHER_DAY, {}, true)).toBe("allow");
  });

  it("assumes the caller has looked when it does not say", () => {
    // Every existing caller passes three arguments and must behave as before.
    expect(rescheduleVerdict(BILLED_VISIT, ANOTHER_DAY, {})).toBe("allow");
    expect(rescheduleVerdict(BILLED_VISIT, ANOTHER_DAY, { hasProcedure: true })).toBe("confirm");
  });

  it("does not make the front desk wait to move a slot within its own day", () => {
    // Most of what reception does is nudge a time by fifteen minutes. Blocking
    // that on a query would be a worse bug than the one being fixed.
    expect(rescheduleVerdict(BILLED_VISIT, "2026-10-31T09:00:00Z", {}, false)).toBe("allow");
  });

  it("does not block a row it cannot read a date from", () => {
    expect(rescheduleVerdict(null, ANOTHER_DAY, {}, false)).toBe("allow");
    expect(rescheduleVerdict({ start_time: "nonsense" }, ANOTHER_DAY, {}, false)).toBe("allow");
    expect(rescheduleVerdict(BILLED_VISIT, null, {}, false)).toBe("allow");
  });

  it("has something to say when it cannot vouch", () => {
    expect(RESCHEDULE_UNKNOWN_MESSAGE).toMatch(/bill|notes/i);
  });
});
