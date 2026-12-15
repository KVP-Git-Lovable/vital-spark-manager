import { describe, it, expect } from "vitest";
import { offerRevenueOf, lineValue, linesOf } from "./offerRevenue";

/**
 * Built from the two invoices that made up the birthday campaign's 4,390
 * rupees. Neither contained the Hydrafacial being offered, so under this rule
 * the campaign's revenue is nothing - which is the honest answer, and the one
 * the clinic asked for.
 */
const HYDRAFACIAL = "hf-0000-0000";
const CONSULT_PUNYA = "7dc3e651-9553-4596-afb7-6e91ce3ec02c";
const CONSULT_VINDHYA = "1776fdba-1b64-41e2-b6a1-fe9497b2c65a";
const HIRSUTISM = "hirs-0000-0000";

const INV_51353 = {
  paid_amount: 850,
  total_amount: 850,
  line_items: [
    {
      kind: "service",
      name: "CONSULTATION - DR PUNYA SUVARNA",
      price: 850,
      qty: 1,
      service_id: CONSULT_PUNYA,
    },
  ],
};
const INV_51362 = {
  paid_amount: 3540,
  total_amount: 3540,
  line_items: [
    {
      kind: "service",
      name: "CONSULTATION- DR VINDHYA PAI",
      price: 600,
      qty: 1,
      service_id: CONSULT_VINDHYA,
    },
    {
      kind: "service",
      name: "Hormonal Hirsutism",
      price: 2940,
      qty: 1,
      service_id: HIRSUTISM,
    },
  ],
};

describe("offerRevenueOf", () => {
  it("counts NOTHING from the invoices that made up the 4,390", () => {
    // The whole reason this exists.
    expect(offerRevenueOf(INV_51353, [HYDRAFACIAL])).toBe(0);
    expect(offerRevenueOf(INV_51362, [HYDRAFACIAL])).toBe(0);
  });

  it("counts only the offer's line, not the rest of the bill", () => {
    const invoice = {
      paid_amount: 2600,
      total_amount: 2600,
      line_items: [
        { price: 2000, qty: 1, service_id: HYDRAFACIAL },
        { price: 600, qty: 1, service_id: CONSULT_VINDHYA },
      ],
    };
    expect(offerRevenueOf(invoice, [HYDRAFACIAL])).toBe(2000);
  });

  it("adds up several offer lines", () => {
    const invoice = {
      paid_amount: 4000,
      total_amount: 4000,
      line_items: [
        { price: 2000, qty: 1, service_id: HYDRAFACIAL },
        { price: 2000, qty: 1, service_id: HIRSUTISM },
      ],
    };
    expect(offerRevenueOf(invoice, [HYDRAFACIAL, HIRSUTISM])).toBe(4000);
  });

  it("multiplies by quantity", () => {
    const invoice = {
      paid_amount: 4000,
      total_amount: 4000,
      line_items: [{ price: 2000, qty: 2, service_id: HYDRAFACIAL }],
    };
    expect(offerRevenueOf(invoice, [HYDRAFACIAL])).toBe(4000);
  });

  it("scales the offer line by the share of the bill actually paid", () => {
    // Half the 2,600 bill paid, so half the 2,000 Hydrafacial line.
    const invoice = {
      paid_amount: 1300,
      total_amount: 2600,
      line_items: [
        { price: 2000, qty: 1, service_id: HYDRAFACIAL },
        { price: 600, qty: 1, service_id: CONSULT_VINDHYA },
      ],
    };
    expect(offerRevenueOf(invoice, [HYDRAFACIAL])).toBe(1000);
  });

  it("counts nothing on an unpaid bill, however large the offer line", () => {
    const invoice = {
      paid_amount: 0,
      total_amount: 5000,
      line_items: [{ price: 5000, qty: 1, service_id: HYDRAFACIAL }],
    };
    expect(offerRevenueOf(invoice, [HYDRAFACIAL])).toBe(0);
  });

  it("never pays out more than the line is worth when the bill is overpaid", () => {
    const invoice = {
      paid_amount: 5000,
      total_amount: 2000,
      line_items: [{ price: 2000, qty: 1, service_id: HYDRAFACIAL }],
    };
    expect(offerRevenueOf(invoice, [HYDRAFACIAL])).toBe(2000);
  });

  it("counts nothing when the journey names no offer at all", () => {
    // Better an honest blank than silently going back to counting everything.
    expect(offerRevenueOf(INV_51362, [])).toBe(0);
  });

  it("counts nothing from an invoice with no readable lines", () => {
    // Old Salesforce invoices have no line_items; they cannot be attributed.
    expect(
      offerRevenueOf(
        { paid_amount: 900, total_amount: 900, line_items: null },
        [HYDRAFACIAL],
      ),
    ).toBe(0);
    expect(
      offerRevenueOf({ paid_amount: 900, total_amount: 900 }, [HYDRAFACIAL]),
    ).toBe(0);
  });

  it("copes with amounts that arrive as strings", () => {
    // numeric columns reach the client as strings.
    const invoice = {
      paid_amount: "2000.00",
      total_amount: "2000.00",
      line_items: [{ price: "2000.00", qty: "1", service_id: HYDRAFACIAL }],
    };
    expect(offerRevenueOf(invoice, [HYDRAFACIAL])).toBe(2000);
  });

  it("falls back to the lines when the bill has no total", () => {
    const invoice = {
      paid_amount: 1000,
      total_amount: null,
      line_items: [{ price: 2000, qty: 1, service_id: HYDRAFACIAL }],
    };
    expect(offerRevenueOf(invoice, [HYDRAFACIAL])).toBe(1000);
  });
});

describe("lineValue and linesOf", () => {
  it("treats a missing quantity as one", () => {
    expect(lineValue({ price: 750 })).toBe(750);
  });
  it("ignores junk in the line array", () => {
    expect(linesOf({ line_items: [null, "x", { price: 1 }] }).length).toBe(1);
  });
  it("returns nothing for a non-array", () => {
    expect(linesOf({ line_items: { price: 1 } }).length).toBe(0);
  });
});
