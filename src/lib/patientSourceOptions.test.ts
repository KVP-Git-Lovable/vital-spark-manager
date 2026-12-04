import { describe, it, expect } from "vitest";
import {
  PATIENT_SOURCE_OPTIONS,
  PATIENT_GENDER_OPTIONS,
  optionsIncluding,
} from "./patientSourceOptions";
import { referralKind, referrerStillApplies } from "./patientReferral";

describe("PATIENT_SOURCE_OPTIONS", () => {
  it("is what the Add Patient form offers", () => {
    expect([...PATIENT_SOURCE_OPTIONS]).toEqual([
      "Walk-in", "Advertisement", "Dr. referral", "Referred by Patient", "Campaign", "Website", "Other",
    ]);
  });

  it("offers Website, and keeps Other last", () => {
    expect(PATIENT_SOURCE_OPTIONS).toContain("Website");
    expect(PATIENT_SOURCE_OPTIONS[PATIENT_SOURCE_OPTIONS.length - 1]).toBe("Other");
  });

  it("does not treat Website as a referral, so no referrer is kept against it", () => {
    // source_referral_doctor holds a doctor's name for one kind of referral and
    // a patient's id for the other. A source that is neither must clear it,
    // and "Website" contains no "refer" for referralKind to catch.
    expect(referralKind("Website")).toBe("none");
    expect(referrerStillApplies("Dr. referral", "Website")).toBe(false);
    expect(referrerStillApplies("Referred by Patient", "Website")).toBe(false);
  });

  it("does not carry the Details tab's old wording, which nothing ever wrote", () => {
    expect(PATIENT_SOURCE_OPTIONS).not.toContain("Other Dr. referral");
  });
});

describe("PATIENT_GENDER_OPTIONS", () => {
  it("keeps the option the Details tab had dropped", () => {
    expect(PATIENT_GENDER_OPTIONS).toContain("Prefer not to say");
  });
});

describe("optionsIncluding", () => {
  const sources = PATIENT_SOURCE_OPTIONS;

  it("keeps a value from before the list existed, so it does not render blank", () => {
    // 4,322 patients are "Social media", 84 are "Reference - other Dr".
    expect(optionsIncluding("Social media", sources)).toEqual([...sources, "Social media"]);
    expect(optionsIncluding("Reference - other Dr", sources)).toContain("Reference - other Dr");
  });

  it("does not repeat a value already on the list", () => {
    const out = optionsIncluding("Walk-in", sources);
    expect(out).toEqual([...sources]);
    expect(out.filter((o) => o === "Walk-in")).toHaveLength(1);
  });

  it("gives the plain list when nothing is stored", () => {
    for (const empty of [null, undefined, "", "   "]) {
      expect(optionsIncluding(empty, sources)).toEqual([...sources]);
    }
  });

  it("never mutates the list it is given", () => {
    // On its OWN array, not the shared constant. Snapshotting the module's
    // list cannot see a push that an earlier test in this file already made -
    // the value is on the list by then, so the second call returns early and
    // the assertion passes against an already-poisoned baseline.
    const canonical = ["Walk-in", "Other"];
    const widened = optionsIncluding("Social media", canonical);
    expect(canonical).toEqual(["Walk-in", "Other"]);
    expect(widened).toEqual(["Walk-in", "Other", "Social media"]);

    // And a fresh array even when it adds nothing, so a caller cannot hand the
    // canonical list on to something that will write to it.
    const unchanged = optionsIncluding("Walk-in", canonical);
    expect(unchanged).not.toBe(canonical);
    expect(canonical).toEqual(["Walk-in", "Other"]);
  });

  it("works the same for gender", () => {
    expect(optionsIncluding("Non-binary", PATIENT_GENDER_OPTIONS)).toContain("Non-binary");
    expect(optionsIncluding("Female", PATIENT_GENDER_OPTIONS)).toEqual([...PATIENT_GENDER_OPTIONS]);
  });
});

