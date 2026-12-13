import { describe, expect, it, vi } from "vitest";

const { bounds } = vi.hoisted(() => ({ bounds: { from: "", to: "" } }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const dates = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-31", "2027-01-01"];
      const field = table === "attendance_records" ? "date" : "start_date";
      const query = {
        select: () => query,
        order: () => query,
        range: () => query,
        gte: (_field: string, value: string) => { bounds.from = value; return query; },
        lte: (_field: string, value: string) => { bounds.to = value; return query; },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(resolve({
          data: dates.filter((date) => date >= bounds.from && date <= bounds.to)
            .map((date) => ({ [field]: date, days: 1, status: "Approved" })),
          error: null,
        })),
      };
      return query;
    },
  },
}));

import { getReport } from "./reportsCatalog";

describe.each([
  { key: "attendance", field: "date" },
  { key: "leave", field: "start_date" },
])("$key report clinic date range", ({ key, field }) => {
  it("includes December 1–31, not November 30 or January 1", async () => {
    const report = getReport(key);
    if (!report) throw new Error(`Missing report: ${key}`);
    const rows = await report.fetcher({
      from: "2026-11-30T18:30:00.000Z",
      to: "2026-12-31T18:29:59.999Z",
    });
    expect(bounds).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(rows.map((row) => row[field])).toEqual(["2026-12-01", "2026-12-02", "2026-12-31"]);
  });

  it("includes only December 1 when that single IST day is selected", async () => {
    const report = getReport(key);
    if (!report) throw new Error(`Missing report: ${key}`);
    const rows = await report.fetcher({
      from: "2026-11-30T18:30:00.000Z",
      to: "2026-12-01T18:29:59.999Z",
    });
    expect(bounds).toEqual({ from: "2026-12-01", to: "2026-12-01" });
    expect(rows.map((row) => row[field])).toEqual(["2026-12-01"]);
  });
});