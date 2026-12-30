/**
 * The petty cash float: what went in, what was spent, what is left.
 *
 * An expense paid "Cash (Petty cash)" comes out of a tin somebody tops up.
 * Recording one without seeing the balance is how a clinic discovers at the
 * end of the month that the tin has been empty for a fortnight.
 *
 * ── Why this is never filtered by the month picker ──
 *
 * The rest of the Expenses page is a month at a time, and the balance must
 * not be. A float is a running total: money put in during November is still
 * in the tin in December. Showing "balance this month" would read as the
 * money available and be wrong by every earlier top-up.
 */

/** The exact string stored on an expense paid from the tin. */
export const PETTY_CASH_MODE = "Cash (Petty cash)";

export interface Movement {
  amount: number | string;
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const total = (rows: Movement[]): number =>
  rows.reduce((t, r) => t + num(r.amount), 0);

export interface PettyCashState {
  toppedUp: number;
  spent: number;
  balance: number;
  /** Nothing has ever gone in or out: the clinic is not using the float. */
  unused: boolean;
  /** Spent more than went in. Means a top-up was never recorded. */
  overdrawn: boolean;
}

export function pettyCashState(
  topups: Movement[],
  pettySpend: Movement[],
): PettyCashState {
  const toppedUp = total(topups);
  const spent = total(pettySpend);
  return {
    toppedUp,
    spent,
    balance: toppedUp - spent,
    unused: toppedUp === 0 && spent === 0,
    overdrawn: toppedUp - spent < 0,
  };
}

/**
 * What the balance becomes if this expense is saved.
 *
 * `alreadyCounted` is what the expense contributed before the edit began:
 * zero for a new one, and its saved amount when an existing petty cash
 * expense is being changed. Without it, editing a 500 to 600 would read as
 * another 600 leaving the tin rather than another 100.
 */
export function balanceAfter(
  balance: number,
  amount: number | string,
  alreadyCounted: number | string = 0,
): number {
  return balance + num(alreadyCounted) - num(amount);
}

/** Is this the payment mode that draws on the float? */
export function isPettyCash(paymentMode: string | null | undefined): boolean {
  return (paymentMode ?? "").trim() === PETTY_CASH_MODE;
}
