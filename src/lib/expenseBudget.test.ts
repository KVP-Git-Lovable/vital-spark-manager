import { describe, it, expect } from "vitest";
import { budgetLines, budgetTotals, periodOf } from "@/lib/expenseBudget";

const CATS = [
  { id: "rent", name: "Rent & Utilities" },
  { id: "mkt", name: "Marketing" },
  { id: "idle", name: "Never used" },
];

describe("budgetLines", () => {
  it("pairs each category's budget with what was spent", () => {
    const lines = budgetLines(
      CATS,
      [{ category_id: "rent", amount: 150000 }],
      [{ category_id: "rent", amount: 120000 }],
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      name: "Rent & Utilities",
      budget: 150000,
      actual: 120000,
      remaining: 30000,
      percentUsed: 80,
      over: false,
    });
  });

  it("marks an overspend and never lets the bar pass 100", () => {
    const [l] = budgetLines(
      CATS,
      [{ category_id: "mkt", amount: 10000 }],
      [{ category_id: "mkt", amount: 25000 }],
    );
    expect(l.over).toBe(true);
    expect(l.remaining).toBe(-15000);
    // A bar at 250% would render as a stripe out of its own box.
    expect(l.percentUsed).toBe(100);
  });

  it("leaves a category with neither budget nor spend out", () => {
    const lines = budgetLines(CATS, [], [{ category_id: "rent", amount: 1 }]);
    expect(lines.map((l) => l.categoryId)).toEqual(["rent"]);
  });

  it("shows spend that has no budget, rather than hiding it", () => {
    const [l] = budgetLines(CATS, [], [{ category_id: "mkt", amount: 25000 }]);
    expect(l).toMatchObject({ budget: 0, actual: 25000, remaining: -25000 });
    // Unknown, not nought and not full: a bar either way would be a lie.
    expect(l.percentUsed).toBeNull();
    // over is about breaching a budget, and there is none to breach.
    expect(l.over).toBe(false);
  });

  it("gathers expenses with no category instead of dropping them", () => {
    const lines = budgetLines(
      CATS,
      [],
      [
        { category_id: null, amount: 500 },
        { category_id: null, amount: 250 },
      ],
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ name: "Uncategorised", actual: 750 });
  });

  it("adds up several budgets or expenses for one category", () => {
    const [l] = budgetLines(
      CATS,
      [
        { category_id: "rent", amount: 100 },
        { category_id: "rent", amount: 50 },
      ],
      [
        { category_id: "rent", amount: 20 },
        { category_id: "rent", amount: 5 },
      ],
    );
    expect(l.budget).toBe(150);
    expect(l.actual).toBe(25);
  });

  it("copes with the strings PostgREST returns for numeric", () => {
    const [l] = budgetLines(
      CATS,
      [{ category_id: "rent", amount: "150000" }],
      [{ category_id: "rent", amount: "60918.45" }],
    );
    expect(l.budget).toBe(150000);
    expect(l.actual).toBeCloseTo(60918.45, 2);
  });

  it("puts the worst overspend first", () => {
    const lines = budgetLines(
      CATS,
      [
        { category_id: "rent", amount: 100 },
        { category_id: "mkt", amount: 100 },
      ],
      [
        { category_id: "rent", amount: 110 },
        { category_id: "mkt", amount: 400 },
      ],
    );
    expect(lines.map((l) => l.name)).toEqual(["Marketing", "Rent & Utilities"]);
  });
});

describe("budgetTotals", () => {
  it("adds the lines up", () => {
    const lines = budgetLines(
      CATS,
      [
        { category_id: "rent", amount: 150000 },
        { category_id: "mkt", amount: 50000 },
      ],
      [
        { category_id: "rent", amount: 120000 },
        { category_id: "mkt", amount: 20000 },
      ],
    );
    expect(budgetTotals(lines)).toMatchObject({
      budget: 200000,
      actual: 140000,
      remaining: 60000,
      percentUsed: 70,
      over: false,
    });
  });

  it("reports no percentage when nothing is budgeted", () => {
    expect(
      budgetTotals(budgetLines(CATS, [], [{ category_id: "rent", amount: 5 }]))
        .percentUsed,
    ).toBeNull();
  });

  it("is all zeroes on an empty month rather than NaN", () => {
    expect(budgetTotals([])).toMatchObject({
      budget: 0,
      actual: 0,
      remaining: 0,
      percentUsed: null,
      over: false,
    });
  });
});

describe("periodOf", () => {
  it("is the first of the month the picker is showing", () => {
    expect(periodOf("2026-12")).toBe("2026-12-01");
  });
});
