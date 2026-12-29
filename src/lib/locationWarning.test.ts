import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { locationWarning } from "@/lib/attendance";

/**
 * Telling somebody their day saved without a location.
 *
 * A quarter of check-ins carry no location, and they are not spread evenly:
 * five of seventeen phones account for almost all of them, which is the shape
 * of a permission left off rather than of bad signal. The app recorded the
 * gap in silence, so nobody learned there was anything to fix.
 */
const warn = (over: Partial<Parameters<typeof locationWarning>[0]> = {}) =>
  locationWarning({ captureLocation: true, hasFix: false, denied: false, ...over });

describe("locationWarning", () => {
  it("says nothing when a location was captured", () => {
    expect(warn({ hasFix: true })).toBeNull();
    expect(warn({ hasFix: true, denied: true })).toBeNull();
  });

  it("says nothing when the clinic is not asking for a location", () => {
    expect(warn({ captureLocation: false })).toBeNull();
    expect(warn({ captureLocation: false, denied: true })).toBeNull();
  });

  it("points at the settings when the permission was refused", () => {
    const m = warn({ denied: true });
    expect(m).toMatch(/not allowed to see where you are/i);
    expect(m).toMatch(/settings/i);
    expect(m).not.toMatch(/window/i);
  });

  it("points at the signal when the phone simply could not find one", () => {
    const m = warn({ denied: false });
    expect(m).toMatch(/could not find one/i);
    expect(m).toMatch(/window|outside/i);
    // Sending someone to a settings screen that is already correct wastes
    // their morning, which is the whole reason the two cases are separate.
    expect(m).not.toMatch(/settings/i);
  });

  it("always leads with the day being saved, whichever cause", () => {
    for (const denied of [true, false]) {
      expect(warn({ denied }), `denied=${denied}`).toMatch(/^Your day is saved/);
    }
  });
});

describe("the check-in shows it", () => {
  const src = () => readFileSync("src/hooks/useMyAttendanceDay.ts", "utf8");

  it("warns only after the row is written, never in place of saving it", () => {
    const s = src();
    const saved = s.indexOf("toast.success(");
    const warned = s.indexOf("locationWarning({");
    expect(saved).toBeGreaterThan(-1);
    expect(warned).toBeGreaterThan(saved);
    expect(s).toMatch(/if \(missing\) toast\.warning\(missing/);
  });

  it("asks the browser for the reason, not just the fix", () => {
    // currentPosition answers Fix | null and loses why; locate keeps it.
    expect(src()).toMatch(/const \{ fix, denied \} = await locate\(\);/);
    expect(src()).not.toMatch(/await currentPosition\(\)/);
  });
});
