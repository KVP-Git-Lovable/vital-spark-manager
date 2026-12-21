import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

/**
 * A prescription cannot be saved with nobody prescribing it.
 *
 * The clinic found a patient's prescription with a blank doctor. The record
 * genuinely had none: the Patient box blocks saving when it is empty and the
 * Doctor box did not, so a doctor who did not pick themselves from the
 * dropdown saved a prescription attributed to no one. Ten procedures since
 * September are in that state, four of them carrying medicines.
 *
 * The printed sheet makes it worse rather than obvious: when there is no
 * doctor, generate-prescription-pdf falls back to the literal word "Doctor"
 * (its `displayDoctor`), so the sheet looks like a label nobody filled in
 * rather than a record with a field missing.
 *
 * Asserted against the source. The dialog is ~2,000 lines with Supabase,
 * router and query dependencies; mounting all of it to read two strings would
 * be slow and brittle in a way that invites deletion - the same reasoning
 * prescriptionTabOrder.test.ts gives for guarding this file the same way.
 */
const FORM = "src/components/procedures/ProcedureFormDialog.tsx";
const PDF = "supabase/functions/generate-prescription-pdf/index.ts";

const read = (p: string) => readFileSync(p, "utf8");

describe("the prescription form requires a doctor", () => {
  it("marks the Doctor field required, as Patient already is", () => {
    const src = read(FORM);
    expect(src).toContain("<Label>Doctor *</Label>");
    // The one it was always modelled on, so the two cannot drift apart.
    expect(src).toContain("<Label>Patient *</Label>");
  });

  it("will not let Save be pressed without one", () => {
    const src = read(FORM);
    const save = src.match(/disabled=\{!patientId[^}]*\}/)?.[0] ?? "";
    expect(save, "no Save disabled-guard found").not.toBe("");
    expect(save).toContain("!staffId");
  });

  it("refuses in the save itself, not only on the button", () => {
    // A disabled button is a courtesy; the mutation is the gate. Voice
    // dictation and the scan path both set these fields without touching it.
    const src = read(FORM);
    expect(src).toMatch(/if \(!staffId \|\| !staffId\.trim\(\)\) \{\s*\n\s*throw new Error\("Choose the doctor before saving\."\);/);
  });

  it("never writes a null doctor onto a new procedure", () => {
    // The insert used to coerce an empty picker to null, which is exactly how
    // a prescription reached a patient with nobody on it.
    const src = read(FORM);
    expect(src).not.toContain("staff_id: staffId && staffId.trim() ? staffId : null");
  });

  it("the printed sheet still has its own fallback, for records saved before this", () => {
    // Not removed: ten existing procedures have no doctor, and the sheet has
    // to render something for them rather than crash.
    expect(read(PDF)).toContain(': "Doctor"');
  });

  it("is actually reading the files, so a silent pass means something", () => {
    for (const path of [FORM, PDF]) {
      expect(read(path).length, `${path} is empty or missing`).toBeGreaterThan(1000);
    }
  });
});
