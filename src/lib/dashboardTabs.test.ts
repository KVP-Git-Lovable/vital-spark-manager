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

describe("dashboard widgets", () => {
  it("names only widgets that exist", () => {
    // A typo here renders nothing at all, with no error anywhere.
    const unknown = DEFAULT_DASHBOARDS.flatMap((d) =>
      d.widgets.filter((w) => !KEYS.has(w)).map((w) => `${d.name} -> ${w}`),
    );
    expect(unknown, unknown.join("\n")).toEqual([]);
  });

  it("puts the attendance GRAPH on the dashboard the clinic actually uses", () => {
    // A graph, not tiles: the tiles were built first, were not what was
    // asked for, and were removed. This is the thing that has to be there.
    const clinic = DEFAULT_DASHBOARDS.find((d) => d.id === "dr360");
    expect(clinic, "Clinic 360 Dashboard is missing").toBeTruthy();
    expect(clinic!.widgets, "attendance_trend is not on Clinic 360").toContain("attendance_trend");
  });

  it("keeps the clinic dashboard free of attendance tiles", () => {
    // They asked for the graph instead, having found the page crowded.
    const clinic = DEFAULT_DASHBOARDS.find((d) => d.id === "dr360")!;
    for (const tile of ["staff_present", "staff_hours", "staff_late", "staff_missing_checkout"]) {
      expect(clinic.widgets, `${tile} is back on Clinic 360`).not.toContain(tile);
    }
  });

  it("leaves Team 360 its own Staff Present tile, which predates all this", () => {
    const team = DEFAULT_DASHBOARDS.find((d) => d.id === "team360")!;
    expect(team.widgets).toContain("staff_present");
    expect(team.widgets).toContain("attendance_trend");
  });

  it("gives every registered widget a label, since that is what a chooser shows", () => {
    for (const w of DASHBOARD_WIDGETS)
      expect(w.label.trim().length).toBeGreaterThan(0);
  });

  it("registers each key once", () => {
    expect(KEYS.size).toBe(DASHBOARD_WIDGETS.length);
  });
});
