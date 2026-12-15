import { describe, it, expect } from "vitest";
import { DASHBOARD_WIDGETS, DEFAULT_DASHBOARDS } from "./dashboardTabs";

/**
 * A widget that exists and is on no dashboard is invisible.
 *
 * That is exactly what happened to attendance: "Staff Present" was written,
 * registered, and listed only on Team 360 - so the clinic, who live on Clinic
 * 360, asked twice why their attendance cards were missing and there was
 * nothing on screen to suggest an answer. Nothing failed; it simply was not
 * there.
 *
 * Two cheap checks close that: the keys a dashboard names must be real, and
 * the clinic's own dashboard must carry the attendance set.
 */
const KEYS = new Set(DASHBOARD_WIDGETS.map((w) => w.key));
const ATTENDANCE = [
  "staff_present",
  "staff_hours",
  "staff_late",
  "staff_missing_checkout",
  // The clinic asked for a GRAPH, not tiles. If this key ever drops off the
  // dashboard the chart silently stops rendering, with nothing to show why -
  // which is exactly how the tiles went missing in the first place.
  "attendance_trend",
];

describe("dashboard widgets", () => {
  it("names only widgets that exist", () => {
    // A typo here renders nothing at all, with no error anywhere.
    const unknown = DEFAULT_DASHBOARDS.flatMap((d) =>
      d.widgets.filter((w) => !KEYS.has(w)).map((w) => `${d.name} -> ${w}`),
    );
    expect(unknown, unknown.join("\n")).toEqual([]);
  });

  it("puts the attendance cards on the dashboard the clinic actually uses", () => {
    const clinic = DEFAULT_DASHBOARDS.find((d) => d.id === "dr360");
    expect(clinic, "Clinic 360 Dashboard is missing").toBeTruthy();
    for (const key of ATTENDANCE) {
      expect(clinic!.widgets, `${key} is not on Clinic 360`).toContain(key);
    }
  });

  it("keeps them on Team 360 as well, where they started", () => {
    const team = DEFAULT_DASHBOARDS.find((d) => d.id === "team360");
    for (const key of ATTENDANCE) expect(team!.widgets).toContain(key);
  });

  it("gives every registered widget a label, since that is what a chooser shows", () => {
    for (const w of DASHBOARD_WIDGETS)
      expect(w.label.trim().length).toBeGreaterThan(0);
  });

  it("registers each key once", () => {
    expect(KEYS.size).toBe(DASHBOARD_WIDGETS.length);
  });
});
