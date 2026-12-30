import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The parts of petty cash that live in the page, guarded as source.
 *
 * The arithmetic is tested properly in pettyCash.test.ts. What cannot be
 * reached without Supabase, a month picker and three dialogs is the wiring,
 * and the wiring is where this feature silently dies: a balance that does
 * not refresh after an expense is saved is worse than no balance, because
 * it is believed.
 */
const src = () => readFileSync("src/pages/Expenses.tsx", "utf8");

describe("the petty cash balance stays true", () => {
  it("refreshes after an expense is saved AND after one is deleted", () => {
    const hits = [
      ...src().matchAll(/queryKey: \["expenses-petty-spend"\] \}\)/g),
    ];
    // Two mutations touch expenses: save and delete.
    expect(hits.length).toBeGreaterThanOrEqual(2);
  });

  it("refreshes the budget comparison on the same two events", () => {
    const hits = [
      ...src().matchAll(/queryKey: \["expenses-month-spend"\] \}\)/g),
    ];
    expect(hits.length).toBeGreaterThanOrEqual(2);
  });

  it("reads the float over all time, never the month picker", () => {
    const s = src();
    const q = s.slice(s.indexOf('queryKey: ["expenses-petty-spend"]'));
    const body = q.slice(0, q.indexOf("});"));
    // A month bound here would make the balance wrong by every earlier top-up.
    expect(body).not.toMatch(/filterMonth/);
    expect(body).not.toMatch(/expense_date/);
  });

  it("the top-up list is not month-bound either", () => {
    const s = src();
    const q = s.slice(s.indexOf('queryKey: ["petty_cash_topups"]'));
    const body = q.slice(0, q.indexOf("});"));
    expect(body).not.toMatch(/filterMonth/);
  });

  it("offers Top up before any petty cash exists, or the first one cannot be recorded", () => {
    const sx = src();
    // The bug this replaces: the card carrying the only Top up button was
    // hidden until the tin had been used, so there was nowhere to record
    // the first top-up. The card must not be behind petty.unused.
    const card = sx.slice(
      sx.indexOf("The petty cash float"),
      sx.indexOf("Budget against actual"),
    );
    expect(card).toMatch(/setShowPettyDialog\(true\)/);
    expect(card).not.toMatch(/\{\(!petty\.unused/);
    // And it says so rather than showing a bare zero with no explanation.
    expect(card).toMatch(/No top-up recorded yet/);
  });

  it("counts only what this expense already took, when editing one", () => {
    const calls = [...src().matchAll(/balanceAfter\([^)]*\)/g)].map(
      (m) => m[0],
    );
    expect(calls.length).toBeGreaterThan(0);
    // Every one of them, not just the first: the balance is shown in several
    // places and one dropping the third argument is a wrong number on screen.
    for (const c of calls) {
      expect(c, c).toMatch(
        /balanceAfter\(petty\.balance, editingExpense\.amount, pettyAlreadyCounted\)/,
      );
    }
    expect(src()).toMatch(
      /setPettyAlreadyCounted\(isPettyCash\(exp\.payment_mode\)/,
    );
    // And a new expense must start from nothing already counted.
    expect(src()).toMatch(
      /const openNewExpense = \(\) => \{\s*\n\s*setPettyAlreadyCounted\(0\);/,
    );
  });
});
