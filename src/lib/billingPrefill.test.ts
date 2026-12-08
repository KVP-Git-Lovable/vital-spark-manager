import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  BILLING_PREFILL_KEY,
  BILLING_PREFILL_MAX_AGE_MS,
  billingPrefillFields,
  hasBillingPrefill,
  readBillingPrefill,
  readFreshBillingPrefill,
} from "./billingPrefill";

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
    expect(billing).toContain("sessionStorage.getItem(BILLING_PREFILL_KEY)");
    for (const file of WRITERS) {
      expect(read(file), file).toContain("BILLING_PREFILL_KEY");
    }
  });

  it("stamps the stash, because Billing now opens on it alone", () => {
    // Without a timestamp readFreshBillingPrefill refuses the payload, and
    // the form would come up blank again - the exact thing being fixed.
    for (const file of WRITERS) {
      expect(read(file), file).toContain("stashedAt: Date.now()");
    }
  });

  it("still sends the flag, now as belt and braces", () => {
    // Kept for the patient-record route and for anybody reading the URL, but
    // nothing depends on it surviving the trip any more.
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

/**
 * The stash now carries its own permission.
 *
 * Billing used to open and fill the form only when it saw `?newInvoice=1`.
 * The router started quoting that to `"1"`, the comparison stopped matching,
 * and every bill raised from an appointment came up blank for days while the
 * payload sat in sessionStorage unread. One intent, two channels, and the
 * fragile one was in charge.
 *
 * So the payload says when it was written, and a recent one is acted on
 * whatever the URL says. The freshness window is what stops an abandoned
 * navigation popping a Create Invoice open on somebody's next visit to
 * Billing.
 */
describe("a stash that opens the form by itself", () => {
  const NOW = 1_765_000_000_000;
  const stash = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      stashedAt: NOW,
      patientId: "pat-1",
      doctorId: "doc-1",
      appointmentId: "apt-1",
      ...over,
    });

  it("hands back the three ids when it was written moments ago", () => {
    expect(readFreshBillingPrefill(stash(), NOW + 1_000)).toEqual({
      patientId: "pat-1",
      doctorId: "doc-1",
      appointmentId: "apt-1",
    });
  });

  it("ignores one left over from earlier", () => {
    // Somebody pressed New Bill, changed their mind, and came back to Billing
    // an hour later. That must not open a half-filled invoice on a patient
    // they are no longer looking at.
    expect(
      readFreshBillingPrefill(stash(), NOW + BILLING_PREFILL_MAX_AGE_MS + 1),
    ).toEqual({});
  });

  it("takes one right on the edge of the window", () => {
    expect(
      readFreshBillingPrefill(stash(), NOW + BILLING_PREFILL_MAX_AGE_MS),
    ).not.toEqual({});
  });

  it("ignores one stamped in the future", () => {
    // A clock that moved, not a fresh intent.
    expect(readFreshBillingPrefill(stash(), NOW - 1)).toEqual({});
  });

  it("ignores one with no timestamp at all", () => {
    // Nothing writes these any more. One that turns up was not written by a
    // screen that knows the stash can now open a form on its own.
    expect(
      readFreshBillingPrefill(JSON.stringify({ patientId: "pat-1" }), NOW),
    ).toEqual({});
    expect(readFreshBillingPrefill(stash({ stashedAt: "soon" }), NOW)).toEqual(
      {},
    );
    expect(
      readFreshBillingPrefill(stash({ stashedAt: Number.NaN }), NOW),
    ).toEqual({});
  });

  it("survives nothing, and rubbish", () => {
    expect(readFreshBillingPrefill(null, NOW)).toEqual({});
    expect(readFreshBillingPrefill("", NOW)).toEqual({});
    expect(readFreshBillingPrefill("{not json", NOW)).toEqual({});
    expect(readFreshBillingPrefill("[]", NOW)).toEqual({});
  });

  it("never lets the timestamp become a field on the bill", () => {
    // Same rule as every other key: the three ids pass and nothing else does.
    const fields = readFreshBillingPrefill(
      stash({ services: ["Botox"], total: 5000 }),
      NOW,
    );
    expect(Object.keys(fields).sort()).toEqual([
      "appointmentId",
      "doctorId",
      "patientId",
    ]);
  });

  it("says when a payload is worth opening the form for", () => {
    expect(hasBillingPrefill({})).toBe(false);
    expect(hasBillingPrefill(readFreshBillingPrefill(stash(), NOW))).toBe(true);
    // A stash that carried only a stale timestamp opens nothing.
    expect(
      hasBillingPrefill(
        readFreshBillingPrefill(
          stash({ patientId: "", doctorId: "", appointmentId: "" }),
          NOW,
        ),
      ),
    ).toBe(false);
  });

  it("still reads a payload the old way where the flag is the gate", () => {
    // readBillingPrefill has no freshness rule and is still used where the
    // URL is doing the asking.
    expect(readBillingPrefill(JSON.stringify({ patientId: "pat-1" }))).toEqual({
      patientId: "pat-1",
    });
  });
});

describe("the one name for the stash", () => {
  it("is the name all three screens use", () => {
    // It was a bare string in three files. Renaming one would have broken the
    // flow with nothing failing to compile.
    expect(BILLING_PREFILL_KEY).toBe("billing_prefill");
    for (const file of [
      "src/pages/Billing.tsx",
      "src/components/appointments/AppointmentDetailSheet.tsx",
      "src/components/procedures/ProcedureDetailSheet.tsx",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src, file).toContain("BILLING_PREFILL_KEY");
      expect(
        src.replace(/BILLING_PREFILL_KEY/g, ""),
        `${file} still hard-codes the key`,
      ).not.toContain('"billing_prefill"');
    }
  });

  it("is read by Billing before the flag, and acted on without it", () => {
    // The whole point. If this reverts to gating on the query string, the
    // next thing that touches a URL takes billing from appointments down.
    const src = readFileSync("src/pages/Billing.tsx", "utf8");
    expect(src).toContain(
      "readFreshBillingPrefill(sessionStorage.getItem(BILLING_PREFILL_KEY)",
    );
    expect(src).toContain("if (!stashed && !flagged) return;");
  });
});
