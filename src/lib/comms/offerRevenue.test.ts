import { describe, it, expect } from "vitest";
import {
  offerRevenueOf,
  lineValue,
  linesOf,
  lineIsOffer,
  offerIndex,
} from "./offerRevenue";

/**
 * Built from the two invoices that made up the birthday campaign's 4,390
 * rupees. Neither contained the Hydrafacial being offered, so under this rule
 * the campaign's revenue is nothing - which is the honest answer, and the one
 * the clinic asked for.
 */
const HYDRAFACIAL = "hf-0000-0000";
const HYDRAFACIAL_NAME = "HYDRAFACIAL (BIRTHDAY COUPON)";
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
    expect(
      offerRevenueOf(INV_51353, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(0);
    expect(
      offerRevenueOf(INV_51362, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(0);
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
    expect(
      offerRevenueOf(invoice, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(2000);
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
    expect(
      offerRevenueOf(invoice, [{ id: HYDRAFACIAL }, { id: HIRSUTISM }]),
    ).toBe(4000);
  });

  it("multiplies by quantity", () => {
    const invoice = {
      paid_amount: 4000,
      total_amount: 4000,
      line_items: [{ price: 2000, qty: 2, service_id: HYDRAFACIAL }],
    };
    expect(
      offerRevenueOf(invoice, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(4000);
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
    expect(
      offerRevenueOf(invoice, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(1000);
  });

  it("counts nothing on an unpaid bill, however large the offer line", () => {
    const invoice = {
      paid_amount: 0,
      total_amount: 5000,
      line_items: [{ price: 5000, qty: 1, service_id: HYDRAFACIAL }],
    };
    expect(
      offerRevenueOf(invoice, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(0);
  });

  it("never pays out more than the line is worth when the bill is overpaid", () => {
    const invoice = {
      paid_amount: 5000,
      total_amount: 2000,
      line_items: [{ price: 2000, qty: 1, service_id: HYDRAFACIAL }],
    };
    expect(
      offerRevenueOf(invoice, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(2000);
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
        [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }],
      ),
    ).toBe(0);
    expect(
      offerRevenueOf({ paid_amount: 900, total_amount: 900 }, [
        { id: HYDRAFACIAL, name: HYDRAFACIAL_NAME },
      ]),
    ).toBe(0);
  });

  it("copes with amounts that arrive as strings", () => {
    // numeric columns reach the client as strings.
    const invoice = {
      paid_amount: "2000.00",
      total_amount: "2000.00",
      line_items: [{ price: "2000.00", qty: "1", service_id: HYDRAFACIAL }],
    };
    expect(
      offerRevenueOf(invoice, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(2000);
  });

  it("falls back to the lines when the bill has no total", () => {
    const invoice = {
      paid_amount: 1000,
      total_amount: null,
      line_items: [{ price: 2000, qty: 1, service_id: HYDRAFACIAL }],
    };
    expect(
      offerRevenueOf(invoice, [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }]),
    ).toBe(1000);
  });
});

/**
 * The clinic chose to count ONLY "HYDRAFACIAL (BIRTHDAY COUPON)".
 *
 * That choice only works if an unlinked line still counts. More than half of
 * this clinic's bill lines carry no service_id, and every Hydrafacial sold in
 * the last 45 days is one of them - so an id-only rule would have reported
 * zero for ever and read as "nobody redeemed it".
 */
describe("a coupon line the biller typed rather than picked", () => {
  const OFFER = [{ id: HYDRAFACIAL, name: HYDRAFACIAL_NAME }];

  it("counts when the line has no service_id but the right name", () => {
    const invoice = {
      paid_amount: 4750,
      total_amount: 4750,
      line_items: [
        {
          name: "HYDRAFACIAL (BIRTHDAY COUPON)",
          price: 4750,
          qty: 1,
          service_id: null,
        },
      ],
    };
    expect(offerRevenueOf(invoice, OFFER)).toBe(4750);
  });

  it("does not care about case or stray spacing", () => {
    const invoice = {
      paid_amount: 4750,
      total_amount: 4750,
      line_items: [
        { name: "  hydrafacial (birthday coupon) ", price: 4750, qty: 1 },
      ],
    };
    expect(offerRevenueOf(invoice, OFFER)).toBe(4750);
  });

  it("still ignores a different Hydrafacial", () => {
    // The clinic asked for the coupon alone, so an ordinary Hydrafacial
    // bought by a messaged patient is not this campaign's revenue.
    const invoice = {
      paid_amount: 7900,
      total_amount: 7900,
      line_items: [
        { name: "Hydrasignature (COSMETIC TREATMENT)", price: 7900, qty: 1 },
      ],
    };
    expect(offerRevenueOf(invoice, OFFER)).toBe(0);
  });

  it("counts the coupon line only, out of a mixed bill", () => {
    const invoice = {
      paid_amount: 5600,
      total_amount: 5600,
      line_items: [
        { name: "HYDRAFACIAL (BIRTHDAY COUPON)", price: 4750, qty: 1 },
        {
          name: "CONSULTATION - DR PUNYA SUVARNA",
          price: 850,
          qty: 1,
          service_id: CONSULT_PUNYA,
        },
      ],
    };
    expect(offerRevenueOf(invoice, OFFER)).toBe(4750);
  });

  it("lets a recorded id beat a name that was edited afterwards", () => {
    // The id was written by the app; the name is free text. A line LINKED to
    // the consultation does not become the offer by being renamed.
    const invoice = {
      paid_amount: 850,
      total_amount: 850,
      line_items: [
        {
          name: "HYDRAFACIAL (BIRTHDAY COUPON)",
          price: 850,
          qty: 1,
          service_id: CONSULT_PUNYA,
        },
      ],
    };
    expect(offerRevenueOf(invoice, OFFER)).toBe(0);
  });

  it("counts a linked coupon line whatever it has been renamed to", () => {
    const invoice = {
      paid_amount: 4750,
      total_amount: 4750,
      line_items: [
        { name: "birthday gift", price: 4750, qty: 1, service_id: HYDRAFACIAL },
      ],
    };
    expect(offerRevenueOf(invoice, OFFER)).toBe(4750);
  });

  it("does not match a nameless line against a nameless offer", () => {
    // Two blanks are not a match, or every unnamed line would count.
    const invoice = {
      paid_amount: 500,
      total_amount: 500,
      line_items: [{ price: 500, qty: 1 }],
    };
    expect(offerRevenueOf(invoice, [{ id: HYDRAFACIAL, name: "" }])).toBe(0);
    expect(offerRevenueOf(invoice, [{ id: HYDRAFACIAL }])).toBe(0);
  });
});

describe("lineIsOffer and offerIndex", () => {
  it("indexes ids and names, dropping the blanks", () => {
    const index = offerIndex([
      { id: "a", name: "Alpha" },
      { id: "b", name: null },
    ]);
    expect([...index.ids].sort()).toEqual(["a", "b"]);
    expect([...index.names]).toEqual(["alpha"]);
  });

  it("judges an unlinked line on its name and a linked one on its id", () => {
    const index = offerIndex([{ id: "a", name: "Alpha" }]);
    expect(lineIsOffer({ name: "alpha" }, index)).toBe(true);
    expect(lineIsOffer({ name: "Alpha", service_id: "zz" }, index)).toBe(false);
    expect(lineIsOffer({ name: "other", service_id: "a" }, index)).toBe(true);
    expect(lineIsOffer({ name: "other" }, index)).toBe(false);
  });

  it("treats a blank service_id as unlinked rather than as an id", () => {
    const index = offerIndex([{ id: "a", name: "Alpha" }]);
    expect(lineIsOffer({ name: "Alpha", service_id: "   " }, index)).toBe(true);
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
