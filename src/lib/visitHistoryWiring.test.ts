import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The per-visit history fix, guarded where it lives.
 *
 * The rule itself is tested in visitHistory.test.ts. What is left is the
 * wiring, and the original bug WAS wiring: one line seeding the box from the
 * patient record. Nothing here would catch that in the mocked suite.
 */
const form = () =>
  readFileSync("src/components/procedures/ProcedureFormDialog.tsx", "utf8");
const sheet = () =>
  readFileSync("src/components/procedures/ProcedureDetailSheet.tsx", "utf8");
const pdf = () =>
  readFileSync("supabase/functions/generate-prescription-pdf/index.ts", "utf8");

describe("a new prescription", () => {
  it("starts with an empty History box", () => {
    expect(form()).toMatch(/medical_history: newVisitHistory\(\)/);
  });

  it("never seeds History from the patient record again", () => {
    // This exact line is the bug the clinic reported.
    expect(form()).not.toMatch(
      /medical_history: patientRecord\.medical_history/,
    );
  });

  it("still seeds the standing facts, which were not the complaint", () => {
    // Skin type and what the patient already takes belong to the patient, not
    // to this visit. Changing them was out of scope.
    const s = form();
    expect(s).toMatch(
      /current_medications: patientRecord\.current_medications \|\| ""/,
    );
    expect(s).toMatch(/skin_type: patientRecord\.skin_type \|\| ""/);
    expect(s).toMatch(
      /previous_treatments: patientRecord\.previous_treatments \|\| ""/,
    );
    expect(s).toMatch(/dietary_advice: patientRecord\.dietary_advice \|\| ""/);
  });

  it("writes the history onto the visit, as a string", () => {
    expect(form()).toMatch(
      /medical_history: historyForSave\(medical\.medical_history\)/,
    );
  });
});

describe("reopening a visit", () => {
  it("shows what was found that day, falling back only for old rows", () => {
    expect(sheet()).toMatch(
      /medical_history: visitHistory\(\(procedure as any\)\?\.medical_history, patientRecord\.medical_history\)/,
    );
  });

  it("writes edits back onto that visit", () => {
    expect(sheet()).toMatch(
      /medical_history: historyForSave\(medical\.medical_history\)/,
    );
  });
});

describe("the printed prescription", () => {
  it("prints the visit's own history, not today's", () => {
    expect(pdf()).toMatch(
      /\["History\/Examination details", procedure\.medical_history \?\? patient\.medical_history\]/,
    );
  });
});

describe("what deliberately did not change", () => {
  it("both screens still keep the patient's standing history up to date", () => {
    // The patient record is still written on save, so the patient page and the
    // currently published build are unaffected by this fix.
    for (const src of [form(), sheet()]) {
      expect(src).toMatch(
        /\.\.\.standingHistoryPatch\(medical\.medical_history\)/,
      );
    }
  });

  it("neither screen can blank the patient's history with an empty box", () => {
    // A new prescription starts with an empty History box, so `|| null` here
    // erased the standing history whenever another medical field was edited.
    for (const src of [form(), sheet()]) {
      expect(src).not.toMatch(
        /medical_history: medical\.medical_history \|\| null/,
      );
    }
  });

  it("the three per-visit fields are untouched", () => {
    for (const src of [form(), sheet()]) {
      expect(src).toMatch(/symptoms: medical\.symptoms \|\| null/);
      expect(src).toMatch(/diagnosis: medical\.diagnosis \|\| null/);
      expect(src).toMatch(/lab_tests: medical\.lab_tests \|\| null/);
    }
  });
});
