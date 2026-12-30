import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Delete, from the row rather than only from inside the record.
 *
 * The mutation already existed but its only button lived in the detail
 * sheet, so clearing a mistyped row meant opening it first.
 */
const src = () => readFileSync("src/pages/Expenses.tsx", "utf8");

describe("the expenses table row", () => {
  it("has a delete beside the edit", () => {
    const s = src();
    expect(s).toMatch(/aria-label=\{`Delete \$\{exp\.title\}`\}/);
    expect(s).toMatch(/aria-label=\{`Edit \$\{exp\.title\}`\}/);
    expect(s).toMatch(/deleteExpense\.mutate\(exp\.id\)/);
  });

  it("asks before deleting, and names the row", () => {
    // One of several rows is going; "Delete this expense?" does not say which.
    expect(src()).toMatch(/confirm\(`Delete "\$\{exp\.title\}"/);
  });

  it("does not claim the delete is permanent, because it is not", () => {
    const s = src();
    // It routes through moveToTrash, and expenses are restorable
    // (trash_allowed_object('expenses') is true).
    expect(s).toMatch(/moveToTrash\("expenses", id\)/);
    expect(s).toMatch(/can be restored from there/);
    expect(s).not.toMatch(/This cannot be undone/);
  });

  it("does not open the record when the row's buttons are pressed", () => {
    // The row itself opens the detail sheet, so both buttons must stop the
    // click, or deleting also opens what was just deleted.
    const cell = src().match(
      /<div className="flex items-center justify-end gap-0\.5">[\s\S]*?<\/div>/,
    );
    expect(cell).toBeTruthy();
    expect([...cell![0].matchAll(/e\.stopPropagation\(\)/g)]).toHaveLength(2);
  });
});
