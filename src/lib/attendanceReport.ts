/**
 * The attendance and leave reports: the figures above them, and the one number
 * the table cannot show on its own.
 *
 * Two things shape this file.
 *
 * A quarter of a month's days can carry a check-in and no check-out - 25 of
 * the first 224 days recorded. Those days are not nothing; somebody worked
 * them. But nobody knows for how long, so they cannot be added up. They are
 * left out of every hours figure and SAID OUT LOUD in a footnote, because a
 * total that quietly swallows a ninth of the month is worse than no total.
 *
 * And lateness is measured against each person's OWN shift, from
 * staff.work_start_time - six different ones are in use, from 09:00 to 11:00 -
 * never against a clinic-wide hour that nobody actually works.
 */
import { hoursWorked } from "@/lib/attendance";
import { isoToIst } from "@/lib/istTime";
import type { ReportSummaryCard } from "@/lib/reportsCatalog";

/**
 * Exact, grouped, never abbreviated.
 *
 * The app-wide formatNumber abbreviates when an admin turns that on, which
 * turns 1,699.5 hours into "1.7K h". That is a fine thing to do to a revenue
 * chart and the wrong thing to do here: "how many hours did the team work" is
 * not answered by "about 1.7 thousand". Indian grouping, to match the rest of
 * the app.
 */
function exact(n: number, decimals = 0): string {
  if (!Number.isFinite(n)) return "\u2014";
  return n.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

/** One day of attendance, flattened by the report's fetcher. */
export interface AttendanceReportRow {
  staff_name?: string | null;
  date?: string | null;
  check_in_time?: string | null;
  check_out_time?: string | null;
  /** Hours worked, or null where the day never got a check-out. */
  hours?: number | null;
  /** Minutes after their own shift start; negative is early. Null if unknown. */
  late_by?: number | null;
}

/** One leave application, flattened by its fetcher. */
export interface LeaveReportRow {
  staff_name?: string | null;
  days?: number | string | null;
  status?: string | null;
}

/**
 * Minutes between a person's shift start and when they actually checked in.
 *
 * Positive is late, negative is early. The check-in is an instant and the
 * shift is a wall-clock time, so the instant is read in IST first - comparing
 * them any other way makes a whole clinic look five and a half hours early.
 */
export function minutesLate(
  checkIn: string | null | undefined,
  workStart: string | null | undefined,
): number | null {
  if (!checkIn || !workStart) return null;
  const ist = isoToIst(checkIn);
  if (!ist) return null;
  const arrived = minutesOfDay(ist.time);
  const due = minutesOfDay(workStart);
  if (arrived === null || due === null) return null;
  return arrived - due;
}

/** "HH:MM" or "HH:MM:SS" to minutes since midnight. */
function minutesOfDay(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Hours as a card shows them.
 *
 * Under a hundred the half hours matter, so one decimal; above it they are
 * noise against a four-figure total and the separator is what helps. A month
 * is about 950 and a year about 11,000, both of which sit comfortably in a
 * quarter-width card.
 */
export function formatHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours))
    return "—";
  if (Math.abs(hours) >= 100) return `${exact(Math.round(hours))} h`;
  return `${exact(hours, 1)} h`;
}

/**
 * Minutes of grace before an arrival counts as late.
 *
 * The clinic's choice, and it matters: the median arrival is two minutes after
 * the shift starts, so counting every minute flags 116 of 224 days and buries
 * the 46 days that are more than half an hour late. At fifteen it flags 62,
 * and those are the ones worth looking at.
 *
 * The Late By column is unaffected - it always shows the real figure, so the
 * grace changes what is COUNTED, never what is REPORTED.
 */
export const LATE_GRACE_MINUTES = 15;

/** Late enough to count, as against merely after the hour. */
export function countsAsLate(lateBy: number | null | undefined): boolean {
  return (
    typeof lateBy === "number" &&
    Number.isFinite(lateBy) &&
    lateBy > LATE_GRACE_MINUTES
  );
}

/** Days with a check-in but no check-out: real days, unmeasurable hours. */
export function openDays(rows: AttendanceReportRow[]): number {
  return rows.filter((r) => r.check_in_time && !r.check_out_time).length;
}

/** The four figures above the attendance table. */
export function attendanceCards(
  rows: AttendanceReportRow[],
): ReportSummaryCard[] {
  const measured = rows.filter(
    (r) => typeof r.hours === "number" && Number.isFinite(r.hours),
  );
  const totalHours = measured.reduce((sum, r) => sum + (r.hours as number), 0);
  const staff = new Set(rows.map((r) => r.staff_name).filter(Boolean)).size;
  const late = rows.filter((r) => countsAsLate(r.late_by)).length;
  const known = rows.filter((r) => typeof r.late_by === "number").length;

  return [
    {
      label: "Days present",
      value: exact(rows.length),
      hint: staff ? `${staff} ${staff === 1 ? "person" : "people"}` : undefined,
    },
    {
      label: "Total hours",
      value: formatHours(totalHours),
      // Said on the card as well as in the footnote: somebody reading only the
      // figure should still know it is not the whole month.
      hint:
        measured.length === rows.length
          ? "every day complete"
          : `${exact(measured.length)} of ${exact(rows.length)} days complete`,
    },
    {
      label: "Average day",
      value: measured.length ? formatHours(totalHours / measured.length) : "—",
      hint: measured.length ? "across complete days" : "no complete days",
    },
    {
      label: "Late arrivals",
      value: known ? exact(late) : "—",
      hint: known
        ? `over ${LATE_GRACE_MINUTES} min past their own shift`
        : "no shift times on file",
    },
  ];
}

/**
 * What the table cannot say for itself.
 *
 * Only ever about the rows the cards were built from, so a note can never
 * disagree with the figure above it.
 */
export function attendanceFootnotes(rows: AttendanceReportRow[]): string[] {
  const notes: string[] = [];
  const open = openDays(rows);
  if (open > 0) {
    notes.push(
      `${exact(open)} of ${exact(rows.length)} days have a check-in but no check-out. ` +
        "Those days are listed, but contribute nothing to Total hours or Average day, " +
        "because how long they lasted was never recorded.",
    );
  }
  const noShift = rows.filter(
    (r) => r.check_in_time && r.late_by === null,
  ).length;
  if (noShift > 0) {
    notes.push(
      `${exact(noShift)} ${noShift === 1 ? "day is" : "days are"} left out of Late arrivals: ` +
        "no shift start time is recorded for that person.",
    );
  }
  notes.push(
    `Late arrivals counts a day only when the check-in is more than ${LATE_GRACE_MINUTES} minutes ` +
      "after that person's own shift start - six different shifts are in use, so there is no single " +
      "clinic hour. The Late By column always shows the real figure, whether or not it counted.",
  );
  return notes;
}

/** The four figures above the leave table. */
export function leaveCards(rows: LeaveReportRow[]): ReportSummaryCard[] {
  const days = rows.reduce((sum, r) => {
    const n = Number(r.days);
    return sum + (Number.isFinite(n) ? n : 0);
  }, 0);
  const byStatus = (name: string) =>
    rows.filter((r) => (r.status ?? "").toLowerCase() === name).length;
  const staff = new Set(rows.map((r) => r.staff_name).filter(Boolean)).size;

  return [
    {
      label: "Applications",
      value: exact(rows.length),
      hint: staff ? `${staff} ${staff === 1 ? "person" : "people"}` : undefined,
    },
    {
      label: "Days requested",
      value: exact(days, 1),
      hint: "half days counted as half",
    },
    {
      label: "Pending",
      value: exact(byStatus("pending")),
      hint: "awaiting a decision",
    },
    { label: "Approved", value: exact(byStatus("approved")) },
  ];
}

/** One attendance row as the dashboard reads it, with the person's shift. */
export interface AttendanceDashboardRow {
  staff_id?: string | null;
  /** The clinic day this row belongs to, as a calendar date. */
  date?: string | null;
  check_in_time?: string | null;
  check_out_time?: string | null;
  staff?: { work_start_time?: string | null } | null;
}

/** The four attendance figures above the dashboard. */
export interface AttendanceDashboardStats {
  /** How many different people checked in. People, not rows. */
  present: number;
  /** Hours actually measured. Days with no check-out contribute nothing. */
  hours: number;
  /** Days more than LATE_GRACE_MINUTES past that person's own shift start. */
  late: number;
  /**
   * People still on the clock: checked in TODAY and not yet out.
   *
   * Kept apart from missingCheckout on purpose. At eleven in the morning
   * everybody is in this state, and calling that a missing check-out would
   * put a red "8" on the dashboard every single day for a clinic that is
   * simply at work.
   */
  stillWorking: number;
  /**
   * Days that ENDED without a check-out - before today, so nobody is coming
   * back to close them. These are the hours nobody can ever count.
   */
  missingCheckout: number;
}

/**
 * The dashboard's attendance figures, by the same rules as the report.
 *
 * Deliberately the same helpers - countsAsLate and hoursWorked - so the
 * dashboard and /reports can never disagree about how many people were late
 * or how many hours the clinic worked. Two screens quoting different numbers
 * for the same week is worse than one screen fewer.
 *
 * `present` counts PEOPLE, not rows: over a month, one person attending
 * twenty days is one person present, not twenty.
 */
export function attendanceDashboardStats(
  rows: AttendanceDashboardRow[],
  /** Today's clinic date, so an open day can be told from an abandoned one. */
  today: string,
): AttendanceDashboardStats {
  const people = new Set<string>();
  let hours = 0;
  let late = 0;
  let stillWorking = 0;
  let missingCheckout = 0;

  for (const r of rows) {
    if (!r.check_in_time) continue;
    if (r.staff_id) people.add(r.staff_id);
    const worked = hoursWorked(r.check_in_time, r.check_out_time);
    if (worked !== null) hours += worked;
    else if (r.date && r.date === today) stillWorking += 1;
    else missingCheckout += 1;
    if (countsAsLate(minutesLate(r.check_in_time, r.staff?.work_start_time))) late += 1;
  }

  return {
    present: people.size,
    hours: Math.round(hours * 100) / 100,
    late,
    stillWorking,
    missingCheckout,
  };
}
