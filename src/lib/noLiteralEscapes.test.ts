import { describe, it, expect } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * A \u20b9 written into JSX TEXT is six characters on screen, not a rupee.
 *
 * Inside a string or a template literal the escape is interpreted and all is
 * well, which is why this is easy to get wrong: the same six characters work
 * in one place and render literally a line away. The clinic saw "\u20b9 0"
 * in the budget dialog.
 *
 * So: inside a JSX text node, the character itself, never the escape.
 */
const files = execSync(`grep -rl 'u20b9\\|u00b7\\|u2014\\|u00a0\\|u2026' --include=*.tsx src/ || true`, {
  encoding: "utf8",
}).split("\n").filter(Boolean).filter((f) => !f.includes(".test."));

/** Strip strings and template literals; what is left is JSX text and code. */
function outsideStrings(src: string): string {
  return src
    .replace(/`(?:[^`\\]|\\.)*`/g, "``")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''");
}

describe("unicode escapes are not written into JSX text", () => {
  it("has files to check, or none use escapes at all", () => {
    expect(Array.isArray(files)).toBe(true);
  });

  it.each(files.length ? files : ["src/pages/Expenses.tsx"])("%s", (file) => {
    const bare = outsideStrings(readFileSync(file, "utf8"));
    const stray = [...bare.matchAll(/\\u[0-9a-fA-F]{4}/g)].map((m) => m[0]);
    expect(stray, `${file} renders these literally: ${stray.join(", ")}`).toEqual([]);
  });
});
