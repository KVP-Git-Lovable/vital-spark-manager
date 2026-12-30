import { describe, it, expect } from "vitest";
import {
  expenseExportFileName,
  expenseExportRows,
  exportTotal,
  EXPENSE_EXPORT_HEADERS,
} from "@/lib/expenseExport";

const one = (
  over: Partial<Parameters<typeof expenseExportRows>[0][number]> = {},
) => ({
  expense_date: "2026-12-18",
  title: "Electricity bill",
  amount: 5600,
  payment_mode: "Cash",
  vendor_name: "MSEB",
  reference_number: "INV-9",
  notes: "",
  description: null,
  expense_categories: { name: "Electricity" },
  ...over,
});

describe("expenseExportRows", () => {
  it("writes the date the way the clinic writes dates", () => {
    expect(expenseExportRows([one()])[0].Date).toBe("18/12/2026");
  });

  it("keeps the amount a number, so Excel can add the column up", () => {
    const [r] = expenseExportRows([one({ amount: "60918.45" })]);
    expect(r.Amount).toBeCloseTo(60918.45, 2);
    expect(typeof r.Amount).toBe("number");
  });

  it("names a missing category rather than leaving a blank", () => {
    expect(
      expenseExportRows([one({ expense_categories: null })])[0].Category,
    ).toBe("Uncategorised");
    expect(
      expenseExportRows([one({ expense_categories: { name: "  " } })])[0]
        .Category,
    ).toBe("Uncategorised");
  });

  it("falls back to the old description when there is no note", () => {
    // Description was retired from the form; rows written before that still
    // carry one, and it would vanish from the export otherwise.
    expect(
      expenseExportRows([one({ notes: "", description: "Bill paid" })])[0]
        .Notes,
    ).toBe("Bill paid");
    // A real note wins over it.
    expect(
      expenseExportRows([
        one({ notes: "Paid in person", description: "Bill paid" }),
      ])[0].Notes,
    ).toBe("Paid in person");
  });

  it("defaults the payment mode the same way the table does", () => {
    expect(
      expenseExportRows([one({ payment_mode: null })])[0]["Payment mode"],
    ).toBe("Cash");
  });

  it("has every header as a key, so no column comes out empty", () => {
    const [r] = expenseExportRows([one()]);
    for (const h of EXPENSE_EXPORT_HEADERS) expect(r).toHaveProperty(h);
    expect(Object.keys(r)).toHaveLength(EXPENSE_EXPORT_HEADERS.length);
  });

  it("survives a row with almost nothing on it", () => {
    const [r] = expenseExportRows([
      {
        expense_date: "",
        title: "",
        amount: "",
        payment_mode: null,
        vendor_name: null,
        reference_number: null,
        notes: null,
        description: null,
      },
    ]);
    expect(r).toMatchObject({
      Date: "",
      Title: "",
      Amount: 0,
      Category: "Uncategorised",
    });
  });
});

describe("expenseExportFileName", () => {
  it("says what is inside without being opened", () => {
    expect(expenseExportFileName("December 2026")).toBe(
      "expenses-December-2026.xlsx",
    );
    expect(expenseExportFileName("10 Mar 2026 to 22 May 2026")).toBe(
      "expenses-10-Mar-2026-to-22-May-2026.xlsx",
    );
  });

  it("never produces a name made of punctuation", () => {
    expect(expenseExportFileName("///")).toBe("expenses-all.xlsx");
    expect(expenseExportFileName("")).toBe("expenses-all.xlsx");
  });
});

describe("exportTotal", () => {
  it("matches the column Excel would sum", () => {
    expect(
      exportTotal(
        expenseExportRows([one({ amount: 100 }), one({ amount: 250.5 })]),
      ),
    ).toBeCloseTo(350.5, 2);
  });

  it("is zero for an empty export, not NaN", () => {
    expect(exportTotal([])).toBe(0);
  });
});
