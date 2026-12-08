import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { billingPrefillFields, readBillingPrefill } from "./billingPrefill";

/**
 * A doctor records a recommended procedure and the bill opened with it already
 * on, priced from the Service Master. The clinic bills what was actually done.
 */

const fromAVisit = {
  patientId: "pat-1",
  doctorId: "doc-1",
  appointmentId: "appt-1",
  services: ["Laser toning", "Hydra signature"],
  products: [{ name: "Sunscreen", product_id: "prod-1", quantity: 2 }],
};

describe("billingPrefillFields", () => {
  it("never carries a service onto the bill", () => {
    const out = billingPrefillFields(fromAVisit);
    expect(out).not.toHaveProperty("services");
    expect(Object.values(out)).not.toContain("Laser toning");
  });

  it("never carries a prescribed medicine onto the bill", () => {
    expect(billingPrefillFields(fromAVisit)).not.toHaveProperty("products");
  });

  it("keeps the patient, the doctor and the visit the bill belongs to", () => {
    // The appointment link is what stops a paid visit reading "No bill".
    expect(billingPrefillFields(fromAVisit)).toEqual({
      patientId: "pat-1",
      doctorId: "doc-1",
      appointmentId: "appt-1",
    });
  });

  it("passes nothing on rather than something blank", () => {
    expect(billingPrefillFields({ patientId: "  ", doctorId: "" })).toEqual({});
    expect(billingPrefillFields({ patientId: "pat-1" })).toEqual({
      patientId: "pat-1",
    });
  });

  it("ignores a key it was never meant to read, however it is spelled", () => {
    // The point of naming what may pass: a new key on the payload, or a new
    // screen sending one, cannot become a line on somebody's bill.
    const out = billingPrefillFields({
      patientId: "pat-1",
      lineItems: [{ name: "Peel", price: 4000 }],
      serviceInputs: [{ name: "Peel", price: 4000 }],
      amount: 4000,
    });
    expect(out).toEqual({ patientId: "pat-1" });
  });

  it("survives anything that is not a payload", () => {
    for (const junk of [null, undefined, "", 0, "a string", [], true]) {
      expect(billingPrefillFields(junk)).toEqual({});
    }
  });
});

describe("readBillingPrefill", () => {
  it("reads what the visit screens stash", () => {
    expect(readBillingPrefill(JSON.stringify(fromAVisit))).toEqual({
      patientId: "pat-1",
      doctorId: "doc-1",
      appointmentId: "appt-1",
    });
  });

  it("opens an empty form rather than throwing on a half-written entry", () => {
    expect(readBillingPrefill("{not json")).toEqual({});
    expect(readBillingPrefill(null)).toEqual({});
    expect(readBillingPrefill("null")).toEqual({});
  });
});

/**
 * The three screens that hand a bill its patient have to agree on the plumbing.
 *
 * "New Bill" on an appointment stashes the patient, the doctor and the visit
 * under a sessionStorage key, then navigates to Billing with a flag in the
 * query. Billing opens the form only when it sees that flag, and fills it only
 * from that key. Both halves are plain strings in three separate files, so
 * either one can be renamed without anything failing to compile.
 *
 * The clinic hit the other half of this: the flag was `?newInvoice=1`, the
 * router quoted it to `"1"`, Billing's `=== "1"` never matched and the form
 * came up with no patient and no doctor. Billing from a patient's own record
 * kept working, because the patient id travels in the URL as a uuid and a uuid
 * is not quoted - which is exactly why it looked like one screen's bug.
 */
describe("the screens that open Billing with a patient already chosen", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const WRITERS = [
    "src/components/appointments/AppointmentDetailSheet.tsx",
    "src/components/procedures/ProcedureDetailSheet.tsx",
  ];

  it("stashes the payload under the key Billing reads", () => {
    const billing = read("src/pages/Billing.tsx");
    expect(billing).toContain('sessionStorage.getItem("billing_prefill")');
    for (const file of WRITERS) {
      expect(read(file), file).toContain('"billing_prefill"');
    }
  });

  it("sends the flag Billing opens the form on", () => {
    // Billing gates on this exact string. If either side is renamed the form
    // stops opening and nothing anywhere fails to build.
    const billing = read("src/pages/Billing.tsx");
    expect(billing).toContain('searchParams.get("newInvoice") !== "1"');
    for (const file of WRITERS) {
      expect(read(file), file).toContain("newInvoice=1");
    }
  });

  it("passes the patient and the doctor, not just the visit", () => {
    // An empty Patient and Doctor on a new bill is what the clinic reported.
    for (const file of WRITERS) {
      const src = read(file);
      expect(src, file).toMatch(/patientId:\s/);
      expect(src, file).toMatch(/doctorId:\s/);
    }
  });
});
