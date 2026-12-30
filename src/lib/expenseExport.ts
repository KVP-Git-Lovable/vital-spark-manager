import { format } from "date-fns";

/**
 * The expenses, as a sheet somebody opens in Excel.
 *
 * Shaping is here and the file writing is in the page, because what goes
 * wrong in an export is the columns, not the library call: a date Excel
 * reads as text, an amount it reads as a string, a column nobody can read
 * without the app open.
 */

export interface ExportableExpense {
  expense_date: string;
  title: string;
  amount: number | string;
  payment_mode: string | null;
  vendor_name: string | null;
  reference_number: string | null;
  notes: string | null;
  description: string | null;
  expense_categories?: { name?: string | null } | null;
}

export const EXPENSE_EXPORT_HEADERS = [
  "Date",
  "Title",
  "Category",
  "Vendor",
  "Payment mode",
  "Reference",
  "Amount",
  "Notes",
] as const;

export interface ExportRow {
  Date: string;
  Title: string;
  Category: string;
  Vendor: string;
  "Payment mode": string;
  Reference: string;
  /** A number, not a string: a column of text cannot be summed in Excel. */
  Amount: number;
  Notes: string;
}

const text = (v: string | null | undefined): string => (v ?? "").trim();

export function expenseExportRows(expenses: ExportableExpense[]): ExportRow[] {
  return expenses.map((e) => ({
    // dd/MM/yyyy, as the clinic writes dates everywhere else.
    Date: e.expense_date ? format(new Date(e.expense_date), "dd/MM/yyyy") : "",
    Title: text(e.title),
    Category: text(e.expense_categories?.name) || "Uncategorised",
    Vendor: text(e.vendor_name) || "",
    "Payment mode": text(e.payment_mode) || "Cash",
    Reference: text(e.reference_number),
    Amount: Number(e.amount) || 0,
    // Description was retired from the form, but rows written before that
    // still carry one and it would be lost from the export otherwise.
    Notes: text(e.notes) || text(e.description),
  }));
}

/** A file name that says what is inside it without being opened. */
export function expenseExportFileName(rangeLabel: string): string {
  const safe =
    rangeLabel.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "all";
  return `expenses-${safe}.xlsx`;
}

/** The total, for a last row that matches what the page showed. */
export function exportTotal(rows: ExportRow[]): number {
  return rows.reduce((t, r) => t + r.Amount, 0);
}
