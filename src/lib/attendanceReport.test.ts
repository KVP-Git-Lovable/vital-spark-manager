import { describe, it, expect } from "vitest";
import {
  minutesLate,
  countsAsLate,
  LATE_GRACE_MINUTES,
  formatHours,
  openDays,
  attendanceCards,
  attendanceFootnotes,
  leaveCards,
  type AttendanceReportRow,
} from "./attendanceReport";

/** A day that was worked end to end. 10:00 to 18:30 IST, shift starts 10:00. */
const complete: AttendanceReportRow = {
  staff_name: "Aruna Mali",
  date: "2026-12-11",
  check_in_time: "2026-12-11T04:30:00+00:00",
  check_out_time: "2026-12-11T13:00:00+00:00",
  hours: 8.5,
  late_by: 0,
};

/** A day somebody forgot to close. A quarter of the real month looks like this. */
const open: AttendanceReportRow = {
  staff_name: "Jyothi",
  date: "2026-12-11",
  check_in_time: "2026-12-11T05:30:00+00:00",
  check_out_time: null,
  hours: null,
  late_by: 12,
};

describe("minutesLate", () => {
  it("reads the check-in in IST, not in UTC", () => {
    // 04:41 UTC is 10:11 in the clinic. Comparing the instant to a wall-clock
    // shift without converting would make everybody look hours early.
    expect(minutesLate("2026-12-11T04:41:00+00:00", "10:00:00")).toBe(11);
  });

  it("counts arriving before the shift as negative", () => {
    expect(minutesLate("2026-12-11T04:13:00+00:00", "10:00:00")).toBe(-17);
  });

  it("is zero on the dot", () => {
    expect(minutesLate("2026-12-11T04:30:00+00:00", "10:00:00")).toBe(0);
  });

  it("handles a shift written without seconds", () => {
    expect(minutesLate("2026-12-11T04:41:00+00:00", "10:00")).toBe(11);
  });

  it("knows nothing when either side is missing or unreadable", () => {
    expect(minutesLate(null, "10:00:00")).toBeNull();
    expect(minutesLate("2026-12-11T04:41:00+00:00", null)).toBeNull();
    expect(minutesLate("not a date", "10:00:00")).toBeNull();
    expect(minutesLate("2026-12-11T04:41:00+00:00", "nonsense")).toBeNull();
    expect(minutesLate("2026-12-11T04:41:00+00:00", "99:99")).toBeNull();
  });
});

describe("formatHours", () => {
  it("keeps the half hours when the figure is small", () => {
    expect(formatHours(8.5)).toBe("8.5 h");
  });

  it("drops to whole hours and separates thousands once it is large", () => {
    // A month is about 950 hours and a year about 11,000; both have to sit in
    // a quarter-width card without wrapping onto a second line.
    expect(formatHours(957.2)).toBe("957 h");
    expect(formatHours(11483.4)).toBe("11,483 h");
  });

  it("says nothing rather than zero when there is nothing to say", () => {
    expect(formatHours(null)).toBe("—");
    expect(formatHours(undefined)).toBe("—");
    expect(formatHours(Number.NaN)).toBe("—");
  });
});

describe("openDays", () => {
  it("counts a check-in with no check-out", () => {
    expect(openDays([complete, open, complete])).toBe(1);
  });

  it("does not count a day that never started", () => {
    expect(openDays([{ check_in_time: null, check_out_time: null }])).toBe(0);
  });
});

describe("attendanceCards", () => {
  it("adds up only the days that were actually measured", () => {
    // The open day must not land in the total as a zero, nor drag the average
    // down as though somebody worked no hours.
    const cards = attendanceCards([complete, open]);
    expect(cards.find((c) => c.label === "Total hours")!.value).toBe("8.5 h");
    expect(cards.find((c) => c.label === "Average day")!.value).toBe("8.5 h");
  });

  it("counts every day as present, open ones included", () => {
    const cards = attendanceCards([complete, open]);
    expect(cards.find((c) => c.label === "Days present")!.value).toBe("2");
  });

  it("says on the card itself when the total is not the whole set", () => {
    const cards = attendanceCards([complete, open]);
    expect(cards.find((c) => c.label === "Total hours")!.hint).toBe(
      "1 of 2 days complete",
    );
  });

  it("says so plainly when nothing is missing", () => {
    const cards = attendanceCards([complete, complete]);
    expect(cards.find((c) => c.label === "Total hours")!.hint).toBe(
      "every day complete",
    );
  });

  it("counts people, not rows, beside the days", () => {
    const cards = attendanceCards([complete, complete, open]);
    expect(cards.find((c) => c.label === "Days present")!.hint).toBe(
      "2 people",
    );
  });

  it("counts a late arrival only once it is past the grace", () => {
    // The clinic chose fifteen minutes. The median arrival is two minutes
    // late, so without a grace most ordinary days would be flagged and the
    // genuinely late ones would be lost among them.
    const cards = attendanceCards([
      { ...complete, late_by: 2 },
      { ...complete, late_by: 40 },
      { ...complete, late_by: -17 },
    ]);
    expect(cards.find((c) => c.label === "Late arrivals")!.value).toBe("1");
  });

  it("names the grace on the card, so the figure cannot be misread", () => {
    const cards = attendanceCards([complete]);
    expect(cards.find((c) => c.label === "Late arrivals")!.hint).toBe(
      "over 15 min past their own shift",
    );
  });

  it("will not pretend to know lateness with no shift times on file", () => {
    const cards = attendanceCards([{ ...complete, late_by: null }]);
    const late = cards.find((c) => c.label === "Late arrivals")!;
    expect(late.value).toBe("—");
    expect(late.hint).toBe("no shift times on file");
  });

  it("gives four cards, which is exactly one row of the grid", () => {
    expect(attendanceCards([complete]).length).toBe(4);
  });

  it("survives an empty report without dividing by zero", () => {
    const cards = attendanceCards([]);
    expect(cards.find((c) => c.label === "Average day")!.value).toBe("—");
    expect(cards.find((c) => c.label === "Total hours")!.value).toBe("0 h");
  });
});

describe("countsAsLate", () => {
  it("is false exactly on the grace, and true one minute past it", () => {
    // An off-by-one here would reclassify every arrival sitting on the line.
    expect(countsAsLate(LATE_GRACE_MINUTES)).toBe(false);
    expect(countsAsLate(LATE_GRACE_MINUTES + 1)).toBe(true);
  });

  it("is false for early, on time, and unknown", () => {
    expect(countsAsLate(-17)).toBe(false);
    expect(countsAsLate(0)).toBe(false);
    expect(countsAsLate(null)).toBe(false);
    expect(countsAsLate(undefined)).toBe(false);
    expect(countsAsLate(Number.NaN)).toBe(false);
  });
});

describe("attendanceFootnotes", () => {
  it("says out loud how much of the period is missing from the total", () => {
    const notes = attendanceFootnotes([complete, open]);
    expect(
      notes.some((n) =>
        n.includes("1 of 2 days have a check-in but no check-out"),
      ),
    ).toBe(true);
    expect(
      notes.some((n) => n.includes("contribute nothing to Total hours")),
    ).toBe(true);
  });

  it("stays quiet about missing check-outs when there are none", () => {
    const notes = attendanceFootnotes([complete]);
    expect(notes.some((n) => n.includes("no check-out"))).toBe(false);
  });

  it("names the days it could not judge for lateness", () => {
    const notes = attendanceFootnotes([{ ...complete, late_by: null }]);
    expect(notes.some((n) => n.includes("left out of Late arrivals"))).toBe(
      true,
    );
  });

  it("always explains what lateness is measured against, and the grace", () => {
    // Six different shifts are in use; a reader who assumes one clinic hour,
    // or no grace, would misread every figure in the column.
    const notes = attendanceFootnotes([complete]);
    expect(notes.some((n) => n.includes("own shift start"))).toBe(true);
    expect(notes.some((n) => n.includes("more than 15 minutes"))).toBe(true);
    expect(
      notes.some((n) =>
        n.includes("Late By column always shows the real figure"),
      ),
    ).toBe(true);
  });
});

describe("leaveCards", () => {
  const rows = [
    { staff_name: "A", days: 2, status: "Pending" },
    { staff_name: "A", days: "1.5", status: "Approved" },
    { staff_name: "B", days: 1, status: "Rejected" },
  ];

  it("adds the days up across whatever type they arrive as", () => {
    // days is numeric in the database and reaches the client as a string.
    expect(
      leaveCards(rows).find((c) => c.label === "Days requested")!.value,
    ).toBe("4.5");
  });

  it("counts pending and approved regardless of how the status is cased", () => {
    expect(leaveCards(rows).find((c) => c.label === "Pending")!.value).toBe(
      "1",
    );
    expect(leaveCards(rows).find((c) => c.label === "Approved")!.value).toBe(
      "1",
    );
  });

  it("counts people behind the applications", () => {
    expect(leaveCards(rows).find((c) => c.label === "Applications")!.hint).toBe(
      "2 people",
    );
  });

  it("gives four cards, one grid row", () => {
    expect(leaveCards(rows).length).toBe(4);
  });
});
