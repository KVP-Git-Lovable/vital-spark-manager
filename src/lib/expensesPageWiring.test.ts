import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The four clinic asks, guarded where they live in the page.
 *
 * The arithmetic is tested in expenseRange and expenseExport. What is left
 * is the wiring, and each of these has a specific way of going quietly wrong.
 */
const src = () => readFileSync("src/pages/Expenses.tsx", "utf8");

describe("the vendor field", () => {
  it("works in names and accepts one the master does not hold", () => {
    // expenses.vendor_name is a text column. In the combobox's default id
    // mode, choosing a vendor writes a uuid into it.
    expect(src()).toMatch(/<VendorCombobox mode="name" allowCustom/);
  });
});

describe("the date field", () => {
  it("offers the calendar, not only typing", () => {
    expect(src()).toMatch(/<DateInput withCalendar/);
  });
});

describe("the period filter", () => {
  it("drives the table, not a hardcoded month", () => {
    const s = src();
    expect(s).toMatch(
      /query\.gte\("expense_date", range\.from\)\.lte\("expense_date", range\.to\)/,
    );
    // The old month arithmetic must be gone, or the two disagree.
    expect(s).not.toMatch(/const start = `\$\{filterMonth\}-01`/);
  });

  it("keys the queries on the range, so changing it refetches", () => {
    const s = src();
    expect(s).toMatch(/queryKey: \["expenses", range\?\.from/);
    expect(s).toMatch(/queryKey: \["expenses-month-spend", range\?\.from/);
  });

  it("hides the budget comparison outside month mode, and says why", () => {
    const s = src();
    // Budgets are monthly; over an arbitrary range the comparison would have
    // to invent a fraction of several months' budgets.
    expect(s).toMatch(/\{showBudgets && lines\.length > 0 && \(/);
    expect(s).toMatch(/Budgets are set per calendar month/);
  });

  it("keeps the budget rows themselves on the month", () => {
    // The comparison is hidden in range mode, but the budgets it reads and
    // the dialog that writes them stay monthly either way.
    const s = src();
    expect(s).toMatch(/\.eq\("period", periodOf\(filterMonth\)\)/);
    expect(s).toMatch(/const period = periodOf\(filterMonth\);/);
  });
});

describe("date-range mode", () => {
  it("hides the monthly budget cards, which a range cannot be held against", () => {
    const s = src();
    expect(s).toMatch(/const showBudgetCards = showBudgets && !!filterMonth;/);
    expect(s.match(/\{showBudgetCards && \(/g)?.length).toBe(2);
  });

  it("lists nothing until both dates are picked", () => {
    // Without this a half-picked range listed every expense ever recorded
    // above cards that read zero.
    expect(src()).toMatch(/if \(needsDates\) return \[\];/);
  });
});

describe("the Excel export", () => {
  it("exports what the filters are showing", () => {
    expect(src()).toMatch(/expenseExportRows\(expenses as never\)/);
  });

  it("loads the sheet library only when asked", () => {
    // It is about half a megabyte and most visits never export.
    const s = src();
    expect(s).toMatch(/await import\("xlsx"\)/);
    expect(s).not.toMatch(/^import \* as XLSX from "xlsx"/m);
  });

  it("names the file after the period it covers", () => {
    expect(src()).toMatch(/expenseExportFileName\(label\)/);
  });

  it("is disabled when there is nothing to export", () => {
    expect(src()).toMatch(
      /onClick=\{exportToExcel\} disabled=\{expenses\.length === 0\}/,
    );
  });
});
