import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { metresBetween, placeLabel, type Fix } from "@/lib/geo";
import { DEFAULT_ATTENDANCE_CONFIG } from "@/lib/attendance";

/**
 * Stamping "The Skin Clinic" instead of whatever road the geocoder picked.
 *
 * The clinic's position was measured from 281 real check-ins: median 5m from
 * 12.879091, 74.850067, with 272 of them inside 150m. The geocoder's own
 * answers were "Kadri Kambala Road, Kadri, Mangaluru, ... 575001" (96 times),
 * "Mallikatte, ..." (44), and a third of the rest in Kannada script - none of
 * which answers the question an admin is actually asking.
 */
const CLINIC = {
  latitude: DEFAULT_ATTENDANCE_CONFIG.clinic_latitude,
  longitude: DEFAULT_ATTENDANCE_CONFIG.clinic_longitude,
  radiusM: DEFAULT_ATTENDANCE_CONFIG.clinic_radius_m,
  label: DEFAULT_ATTENDANCE_CONFIG.clinic_place_label,
};
/** A fix as the browser hands it over, accuracy and all. */
const at = (latitude: number, longitude: number): Fix => ({ latitude, longitude, accuracy: 12 });
const AT_CLINIC = at(12.879091, 74.850067);

describe("metresBetween", () => {
  it("is zero at the same point", () => {
    expect(metresBetween(AT_CLINIC, AT_CLINIC)).toBe(0);
  });

  it("narrows longitude by the latitude", () => {
    // A degree of longitude at 12.88N is about 2.5% shorter than a degree of
    // latitude. Treating them as equal reads every east-west gap long.
    const northSouth = metresBetween(AT_CLINIC, { ...AT_CLINIC, latitude: AT_CLINIC.latitude + 0.01 });
    const eastWest = metresBetween(AT_CLINIC, { ...AT_CLINIC, longitude: AT_CLINIC.longitude + 0.01 });
    expect(northSouth).toBeGreaterThan(eastWest);
    expect(eastWest / northSouth).toBeCloseTo(Math.cos((12.879091 * Math.PI) / 180), 3);
  });

  it("measures a known separation", () => {
    // 0.001 degrees of latitude is 111.32m by definition of the constant.
    expect(metresBetween(AT_CLINIC, { ...AT_CLINIC, latitude: AT_CLINIC.latitude + 0.001 }))
      .toBeCloseTo(111.32, 1);
  });
});

describe("placeLabel", () => {
  it("names the clinic when the fix is on its doorstep", () => {
    expect(placeLabel(AT_CLINIC, CLINIC)).toBe("The Skin Clinic");
  });

  it("still names it at the edge of the radius, and not beyond", () => {
    // 150m is about 0.001347 degrees of latitude.
    const inside = at(12.879091 + 0.00130, 74.850067);
    const outside = at(12.879091 + 0.00200, 74.850067);
    expect(metresBetween(inside, AT_CLINIC)).toBeLessThan(150);
    expect(metresBetween(outside, AT_CLINIC)).toBeGreaterThan(150);
    expect(placeLabel(inside, CLINIC)).toBe("The Skin Clinic");
    expect(placeLabel(outside, CLINIC)).toBeNull();
  });

  it("counts a fix exactly on the radius as inside it", () => {
    // Pins <= rather than <. Picked by measuring the point, so the two are
    // equal to the last bit rather than merely close.
    const edge = at(12.879091 + 0.001, 74.850067);
    const exactly = metresBetween(edge, AT_CLINIC);
    expect(placeLabel(edge, { ...CLINIC, radiusM: exactly })).toBe("The Skin Clinic");
    expect(placeLabel(edge, { ...CLINIC, radiusM: exactly - 0.001 })).toBeNull();
  });

  it("falls back to the geocoder when the clinic has no position set", () => {
    expect(placeLabel(AT_CLINIC, { ...CLINIC, latitude: null })).toBeNull();
    expect(placeLabel(AT_CLINIC, { ...CLINIC, longitude: null })).toBeNull();
  });

  it("does not call the null island the clinic", () => {
    // Without the null check, null becomes 0 in the arithmetic, so an unset
    // clinic sits at 0,0 - and somebody standing there would be stamped with
    // the clinic's name. Contrived, but it is the whole point of the guard.
    expect(placeLabel(at(0, 0), { ...CLINIC, latitude: null, longitude: null }))
      .toBeNull();
  });

  it("falls back when the radius or the label is meaningless", () => {
    expect(placeLabel(AT_CLINIC, { ...CLINIC, radiusM: 0 })).toBeNull();
    expect(placeLabel(AT_CLINIC, { ...CLINIC, radiusM: -5 })).toBeNull();
    expect(placeLabel(AT_CLINIC, { ...CLINIC, label: "   " })).toBeNull();
  });

  it("falls back when there is no fix at all", () => {
    expect(placeLabel(null, CLINIC)).toBeNull();
    expect(placeLabel(at(NaN, 74.85), CLINIC)).toBeNull();
  });

  it("the real check-in that was 2km away is not called the clinic", () => {
    expect(placeLabel(at(12.8965, 74.8585), CLINIC)).toBeNull();
  });
});

describe("the check-in uses it before the geocoded address", () => {
  it("prefers the clinic label and falls back to the map service", () => {
    const src = readFileSync("src/hooks/useMyAttendanceDay.ts", "utf8");
    expect(src).toMatch(/address = placeLabel\(fix, \{/);
    expect(src).toMatch(/\}\) \?\? located\?\.address \?\? null;/);
  });
});
