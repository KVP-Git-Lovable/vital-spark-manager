import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Every staff-facing screen that captions a patient photograph shows the TIME
 * as well as the date. The clinic photographs a patient, treats them, and
 * photographs them again the same afternoon; a column of captions all reading
 * 24/12/2026 cannot tell the before from the after.
 *
 * These are source-text guards rather than mounted tests because three of the
 * four files are 2,000-4,000 line components whose real render needs an
 * appointment, a procedure and a signed storage URL. The guards are cheap and
 * they catch the thing that actually regresses: somebody swapping the helper
 * back to the date-only one. How the time itself formats is proved in
 * src/lib/dateInput.test.ts.
 *
 * Deliberately NOT covered: SkinTracker's before/after labels, which span
 * weeks and would only be cluttered by a time; the patient portal, which is
 * patient-facing; and global search results.
 */
const read = (p: string) => readFileSync(p, "utf8");

describe("photo captions carry the time, not just the date", () => {
  it("the patient's Photos tab", () => {
    const src = read("src/pages/PatientDetail.tsx");
    expect(src).toMatch(/\{displayDateTime\(photo\.taken_at\)\}/);
    expect(src).not.toMatch(/\{displayDate\(photo\.taken_at\)\}/);
  });

  it("the full-size photo viewer", () => {
    const src = read("src/components/patients/PhotoViewer.tsx");
    expect(src).toMatch(/displayDateTime\(takenAt\)/);
    expect(src).not.toMatch(/displayDate\(takenAt\)/);
  });

  it("the clinic-wide Photos gallery, in the grid and in its viewer", () => {
    const src = read("src/pages/Photos.tsx");
    expect(src).toMatch(/\{displayDateTime\(photo\.taken_at\)\}/);
    expect(src).toMatch(/\{displayDateTime\(viewPhoto\.taken_at\)\}/);
    expect(src).not.toMatch(/displayDate\((?:photo|viewPhoto)\.taken_at\)/);
  });

  it("the procedure sheet's photo strip", () => {
    const src = read("src/components/procedures/ProcedureDetailSheet.tsx");
    expect(src).toMatch(/photo\.taken_at \? displayDateTime\(photo\.taken_at\)/);
    expect(src).not.toMatch(/format\(new Date\(photo\.taken_at\), "dd\/MM\/yyyy"\)/);
  });

  it("the appointment sheet's photo strips, keeping their own date wording", () => {
    const src = read("src/components/appointments/AppointmentDetailSheet.tsx");
    const withTime = src.match(/format\(new Date\(photo\.taken_at\), "dd MMM yyyy, h:mm a"\)/g);
    expect(withTime).toHaveLength(2);
    expect(src).not.toMatch(/format\(new Date\(photo\.taken_at\), "dd MMM yyyy"\)/);
  });
});
