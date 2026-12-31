import { format } from "date-fns";

/**
 * What stretch of time the Expenses page is showing.
 *
 * It was a month and only a month. A clinic asked for an arbitrary range -
 * a quarter, a week, the days either side of a stocktake - so the filter now
 * has two modes.
 *
 * Budgets stay monthly. A budget is set per category per calendar month, so
 * "budget against actual" over 10 March to 22 May has no honest answer: it
 * would have to invent a fraction of three months' budgets. The page shows
 * the comparison in month mode and says why it is absent in range mode,
 * rather than showing a number nobody could defend.
 */

export type RangeMode = "month" | "custom";

export interface DateRange {
  /** Inclusive, as the expense_date column stores it: yyyy-MM-dd. */
  from: string;
  to: string;
}

/** The last day of the month a yyyy-MM string names. */
export function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return "";
  // Day 0 of the next month is the last day of this one, and it handles
  // February and leap years without a table.
  return format(new Date(y, m, 0), "yyyy-MM-dd");
}

/** The range the table should query, whichever mode is on. */
export function activeRange(
  mode: RangeMode,
  month: string,
  custom: Partial<DateRange>,
): DateRange | null {
  if (mode === "month") {
    if (!month) return null;
    return { from: `${month}-01`, to: monthEnd(month) };
  }
  const from = (custom.from || "").trim();
  const to = (custom.to || "").trim();
  // A half-filled range is not a range yet: filtering on one end would
  // silently show everything since a date, which is not what was asked for.
  if (!from || !to) return null;
  // Entered backwards is a slip, not an empty result. Read it either way.
  return from <= to ? { from, to } : { from: to, to: from };
}

/** Plain words for the heading, so the reader knows what they are looking at. */
export function rangeLabel(
  mode: RangeMode,
  month: string,
  custom: Partial<DateRange>,
): string {
  if (mode === "month")
    return month ? format(new Date(`${month}-01`), "MMMM yyyy") : "All time";
  const r = activeRange(mode, month, custom);
  if (!r) return "Pick both dates";
  const f = format(new Date(r.from), "d MMM yyyy");
  const t = format(new Date(r.to), "d MMM yyyy");
  return f === t ? f : `${f} to ${t}`;
}

/** Budgets are monthly, so the comparison only means something in month mode. */
export function budgetComparisonApplies(mode: RangeMode): boolean {
  return mode === "month";
}

/**
 * Date-range mode with one or both dates still missing.
 *
 * activeRange is null here, and null also means "no date filter" when the
 * month box is cleared. The table must not treat the two alike: a half-typed
 * range would list every expense ever recorded above cards that read zero.
 * While this is true the page shows nothing and asks for the dates.
 */
export function waitingForDates(
  mode: RangeMode,
  custom: Partial<DateRange>,
): boolean {
  return mode === "custom" && activeRange(mode, "", custom) === null;
}
