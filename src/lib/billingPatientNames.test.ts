import { describe, it, expect } from "vitest";
import { patientIdsNeedingName } from "./billingPatientNames";

/**
 * Billing used to read all 28,178 patients on every visit to serve a fallback
 * that fires only when an invoice has no patient_name. None of the clinic's
 * 49,342 invoices is missing one, so the page waited on about thirty
 * sequential requests for a map it never read.
 *
 * These assertions are what keep the fallback honest while it asks for
 * nothing in the normal case.
 */
describe("which invoices still need a name looked up", () => {
  it("asks for nothing when every invoice carries its own name", () => {
    // The clinic's actual state: 0 of 49,342 missing. This is the assertion
    // that the common case costs no request at all.
    expect(
      patientIdsNeedingName([
        { patient_id: "p1", patient_name: "Asha Rao" },
        { patient_id: "p2", patient_name: "Bhavna Shet" },
      ]),
    ).toEqual([]);
  });

  it("asks for the one that is missing", () => {
    expect(
      patientIdsNeedingName([
        { patient_id: "p1", patient_name: "Asha Rao" },
        { patient_id: "p2", patient_name: null },
      ]),
    ).toEqual(["p2"]);
  });

  it("treats a name of spaces as missing, because it renders as a blank cell", () => {
    expect(patientIdsNeedingName([{ patient_id: "p2", patient_name: "   " }])).toEqual(["p2"]);
  });

  it("treats an absent name field as missing", () => {
    expect(patientIdsNeedingName([{ patient_id: "p2" }])).toEqual(["p2"]);
  });

  it("skips an invoice with no patient at all, which nothing could look up", () => {
    expect(patientIdsNeedingName([{ patient_id: null, patient_name: null }])).toEqual([]);
    expect(patientIdsNeedingName([{ patient_id: "   ", patient_name: null }])).toEqual([]);
  });

  it("asks once for a patient on several unnamed invoices", () => {
    expect(
      patientIdsNeedingName([
        { patient_id: "p2", patient_name: null },
        { patient_id: "p2", patient_name: "" },
      ]),
    ).toEqual(["p2"]);
  });

  it("returns a stable order, so the query key does not change between renders", () => {
    // An unstable key refetches on every render - the exact fault being
    // removed here, reintroduced by the fix for it.
    const a = patientIdsNeedingName([
      { patient_id: "p9", patient_name: null },
      { patient_id: "p1", patient_name: null },
    ]);
    const b = patientIdsNeedingName([
      { patient_id: "p1", patient_name: null },
      { patient_id: "p9", patient_name: null },
    ]);
    expect(a).toEqual(b);
    expect(a).toEqual(["p1", "p9"]);
  });

  it("copes with no invoices loaded yet", () => {
    expect(patientIdsNeedingName([])).toEqual([]);
    expect(patientIdsNeedingName(null)).toEqual([]);
    expect(patientIdsNeedingName(undefined)).toEqual([]);
  });
});
