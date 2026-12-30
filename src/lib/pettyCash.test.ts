import { describe, it, expect } from "vitest";
import {
  balanceAfter,
  isPettyCash,
  pettyCashState,
  PETTY_CASH_MODE,
} from "@/lib/pettyCash";

describe("pettyCashState", () => {
  it("is what went in less what was spent", () => {
    expect(
      pettyCashState([{ amount: 10000 }], [{ amount: 2500 }]),
    ).toMatchObject({
      toppedUp: 10000,
      spent: 2500,
      balance: 7500,
      unused: false,
      overdrawn: false,
    });
  });

  it("adds up several top-ups and several expenses", () => {
    const s = pettyCashState(
      [{ amount: 5000 }, { amount: 5000 }],
      [{ amount: 100 }, { amount: 250 }],
    );
    expect(s.toppedUp).toBe(10000);
    expect(s.spent).toBe(350);
    expect(s.balance).toBe(9650);
  });

  it("calls it unused when nothing has gone in or out", () => {
    expect(pettyCashState([], []).unused).toBe(true);
    // A tin with money in it is in use even if nothing has been spent.
    expect(pettyCashState([{ amount: 1 }], []).unused).toBe(false);
    // And spending before any top-up was recorded is very much in use - it
    // is the case the clinic most needs to see, not one to hide as "unused".
    expect(pettyCashState([], [{ amount: 500 }]).unused).toBe(false);
  });

  it("flags an overdrawn tin, which means a top-up was never recorded", () => {
    const s = pettyCashState([{ amount: 1000 }], [{ amount: 1500 }]);
    expect(s.overdrawn).toBe(true);
    expect(s.balance).toBe(-500);
  });

  it("is not overdrawn at exactly zero", () => {
    expect(
      pettyCashState([{ amount: 1000 }], [{ amount: 1000 }]).overdrawn,
    ).toBe(false);
  });

  it("copes with the strings PostgREST returns for numeric", () => {
    expect(
      pettyCashState([{ amount: "10000" }], [{ amount: "60918.45" }]).balance,
    ).toBeCloseTo(-50918.45, 2);
  });
});

describe("balanceAfter", () => {
  it("takes a new expense off the balance", () => {
    expect(balanceAfter(7500, 500)).toBe(7000);
  });

  it("counts only the difference when an existing expense is edited", () => {
    // The trap: 500 already left the tin. Changing it to 600 takes 100 more,
    // not another 600.
    expect(balanceAfter(7000, 600, 500)).toBe(6900);
  });

  it("gives money back when an edit lowers the amount", () => {
    expect(balanceAfter(7000, 200, 500)).toBe(7300);
  });

  it("treats an empty or unreadable amount as nothing yet typed", () => {
    expect(balanceAfter(7500, "")).toBe(7500);
    expect(balanceAfter(7500, "abc")).toBe(7500);
    // Not merely falsy-checked: Infinity is truthy and would otherwise sail
    // through and make the balance -Infinity on screen.
    expect(balanceAfter(7500, "Infinity")).toBe(7500);
    expect(balanceAfter(7500, Number.POSITIVE_INFINITY)).toBe(7500);
  });
});

describe("isPettyCash", () => {
  it("matches only the petty cash mode", () => {
    expect(isPettyCash(PETTY_CASH_MODE)).toBe(true);
    // Plain Cash is the till, not the tin, and must not draw on the float.
    expect(isPettyCash("Cash")).toBe(false);
    expect(isPettyCash("UPI")).toBe(false);
    expect(isPettyCash(null)).toBe(false);
    expect(isPettyCash("")).toBe(false);
  });

  it("ignores stray spacing around a stored value", () => {
    expect(isPettyCash(`  ${PETTY_CASH_MODE}  `)).toBe(true);
  });
});
