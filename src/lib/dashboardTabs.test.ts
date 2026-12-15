import { describe, it, expect } from "vitest";
import { DASHBOARD_WIDGETS, DEFAULT_DASHBOARDS } from "./dashboardTabs";

/**
 * A widget that exists and is on no dashboard is invisible.
 *
 * That is how "Staff Present" went unnoticed: written, registered, and listed
 * only on Team 360, while the clinic live on Clinic 360. Nothing failed; it
 * simply was not there, and there was nothing on screen to suggest why.
 *
 * Attendance has since been taken off the clinic's dashboard altogether - the
 * tiles first, then the graph - because the page was crowded and they wanted
 * it back the way it was. The attendance REPORT at /reports is where those
 * figures live now. What is pinned below is that the dashboard stays clear of
 * them, and that no dashboard names a widget that does not exist.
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

  it("keeps the clinic dashboard clear of attendance entirely", () => {
    // Tiles and graph alike. They were added, looked at, and asked for
    // removal; putting either back is a decision, not a tidy-up.
    const clinic = DEFAULT_DASHBOARDS.find((d) => d.id === "dr360");
    expect(clinic, "Clinic 360 Dashboard is missing").toBeTruthy();
    for (const key of [
      "staff_present", "staff_hours", "staff_late", "staff_missing_checkout", "attendance_trend",
    ]) {
      expect(clinic!.widgets, `${key} is back on Clinic 360`).not.toContain(key);
    }
  });

  it("leaves Team 360 its own Staff Present tile, which predates all this", () => {
    // Never part of what was asked to go: it was there before, on its own
    // dashboard, and was not deleted on the way past.
    const team = DEFAULT_DASHBOARDS.find((d) => d.id === "team360")!;
    expect(team.widgets).toContain("staff_present");
  });

  it("gives every registered widget a label, since that is what a chooser shows", () => {
    for (const w of DASHBOARD_WIDGETS)
      expect(w.label.trim().length).toBeGreaterThan(0);
  });

  it("registers each key once", () => {
    expect(KEYS.size).toBe(DASHBOARD_WIDGETS.length);
  });
});
