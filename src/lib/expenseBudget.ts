/**
 * Budget against actual, per expense category, for one month.
 *
 * The expenses page could say what had been spent but not whether that was a
 * lot. A total of six thousand means nothing without the number it was meant
 * to come in under.
 *
 * Kept out of the page so the arithmetic can be tested without a dialog, a
 * month picker and Supabase. The page does the fetching; this does the sums.
 */

export interface BudgetRow {
  category_id: string;
  amount: number | string;
}

export interface SpendRow {
  category_id: string | null;
  amount: number | string;
}

export interface CategoryLine {
  categoryId: string;
  name: string;
  budget: number;
  actual: number;
  /** Positive is money left; negative is an overspend. */
  remaining: number;
  /** Share of the budget used, 0-100 for the bar. Null when there is no budget. */
  percentUsed: number | null;
  over: boolean;
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * One line per category that has a budget or any spend.
 *
 * A category with neither is left out: a clinic with thirty heads and four in
 * use wants to read four rows, not twenty-six zeroes. Spend with no category
 * is gathered under one line rather than dropped, because money that left the
 * clinic has to appear somewhere.
 */
export function budgetLines(
  categories: { id: string; name: string }[],
  budgets: BudgetRow[],
  spend: SpendRow[],
  uncategorisedLabel = "Uncategorised",
): CategoryLine[] {
  const budgetBy = new Map<string, number>();
  for (const b of budgets)
    budgetBy.set(
      b.category_id,
      num(budgetBy.get(b.category_id)) + num(b.amount),
    );

  const spendBy = new Map<string, number>();
  let loose = 0;
  for (const s of spend) {
    if (!s.category_id) {
      loose += num(s.amount);
      continue;
    }
    spendBy.set(s.category_id, num(spendBy.get(s.category_id)) + num(s.amount));
  }

  const lines: CategoryLine[] = [];
  for (const c of categories) {
    const budget = num(budgetBy.get(c.id));
    const actual = num(spendBy.get(c.id));
    if (budget === 0 && actual === 0) continue;
    lines.push(line(c.id, c.name, budget, actual));
  }
  if (loose > 0) lines.push(line("", uncategorisedLabel, 0, loose));

  // Worst overspend first: the row that needs attention should not be found
  // by scrolling.
  return lines.sort((a, b) => a.remaining - b.remaining);
}

function line(
  categoryId: string,
  name: string,
  budget: number,
  actual: number,
): CategoryLine {
  return {
    categoryId,
    name,
    budget,
    actual,
    remaining: budget - actual,
    // No budget is not 0% used and not 100%: it is unknown, and a bar would
    // be a lie either way.
    percentUsed:
      budget > 0 ? Math.min(100, Math.round((actual / budget) * 100)) : null,
    over: budget > 0 && actual > budget,
  };
}

/** The month's totals, for the cards above the table. */
export function budgetTotals(lines: CategoryLine[]): {
  budget: number;
  actual: number;
  remaining: number;
  percentUsed: number | null;
  over: boolean;
} {
  const budget = lines.reduce((t, l) => t + l.budget, 0);
  const actual = lines.reduce((t, l) => t + l.actual, 0);
  return {
    budget,
    actual,
    remaining: budget - actual,
    percentUsed:
      budget > 0 ? Math.min(100, Math.round((actual / budget) * 100)) : null,
    over: budget > 0 && actual > budget,
  };
}

/** The first of the month, as the budget rows store it. */
export function periodOf(filterMonth: string): string {
  return `${filterMonth}-01`;
}
