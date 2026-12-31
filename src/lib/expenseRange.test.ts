import { describe, it, expect } from "vitest";
import {
  activeRange,
  budgetComparisonApplies,
  waitingForDates,
  monthEnd,
  rangeLabel,
} from "@/lib/expenseRange";

describe("monthEnd", () => {
  it("is the last day, whatever the month's length", () => {
    expect(monthEnd("2026-01")).toBe("2026-01-31");
    expect(monthEnd("2026-04")).toBe("2026-04-30");
    expect(monthEnd("2026-12")).toBe("2026-12-31");
  });

  it("gets February right in a leap year and a common one", () => {
    expect(monthEnd("2024-02")).toBe("2024-02-29");
    expect(monthEnd("2026-02")).toBe("2026-02-28");
  });
});

describe("activeRange", () => {
  it("covers the whole month in month mode", () => {
    expect(activeRange("month", "2026-12", {})).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("uses the two dates in custom mode", () => {
    expect(
      activeRange("custom", "2026-12", {
        from: "2026-03-10",
        to: "2026-05-22",
      }),
    ).toEqual({ from: "2026-03-10", to: "2026-05-22" });
  });

  it("reads a backwards range the right way round", () => {
    // A slip, not an empty table.
    expect(
      activeRange("custom", "", { from: "2026-05-22", to: "2026-03-10" }),
    ).toEqual({ from: "2026-03-10", to: "2026-05-22" });
  });

  it("is nothing until both ends are given", () => {
    // Filtering on one end would quietly show everything since a date.
    expect(activeRange("custom", "", { from: "2026-03-10" })).toBeNull();
    expect(activeRange("custom", "", { to: "2026-05-22" })).toBeNull();
    expect(activeRange("custom", "", {})).toBeNull();
  });

  it("is a single day when both ends match", () => {
    expect(
      activeRange("custom", "", { from: "2026-03-10", to: "2026-03-10" }),
    ).toEqual({ from: "2026-03-10", to: "2026-03-10" });
  });
});

describe("rangeLabel", () => {
  it("names the month in month mode", () => {
    expect(rangeLabel("month", "2026-12", {})).toBe("December 2026");
  });

  it("names both ends in custom mode", () => {
    expect(
      rangeLabel("custom", "", { from: "2026-03-10", to: "2026-05-22" }),
    ).toBe("10 Mar 2026 to 22 May 2026");
  });

  it("names one day once, not twice", () => {
    expect(
      rangeLabel("custom", "", { from: "2026-03-10", to: "2026-03-10" }),
    ).toBe("10 Mar 2026");
  });

  it("asks for the missing end rather than showing a half range", () => {
    expect(rangeLabel("custom", "", { from: "2026-03-10" })).toBe(
      "Pick both dates",
    );
  });
});

describe("budgetComparisonApplies", () => {
  it("is only honest over a calendar month", () => {
    // A budget is set per month; over 10 March to 22 May the comparison would
    // have to invent a fraction of three months' budgets.
    expect(budgetComparisonApplies("month")).toBe(true);
    expect(budgetComparisonApplies("custom")).toBe(false);
  });
});

describe("waitingForDates", () => {
  it("is true until both ends of a custom range are picked", () => {
    expect(waitingForDates("custom", {})).toBe(true);
    expect(waitingForDates("custom", { from: "2026-03-10" })).toBe(true);
    expect(waitingForDates("custom", { to: "2026-03-10" })).toBe(true);
    expect(
      waitingForDates("custom", { from: "2026-03-10", to: "2026-05-22" }),
    ).toBe(false);
  });

  it("is never true in month mode, where no month means all time", () => {
    expect(waitingForDates("month", {})).toBe(false);
  });
});
