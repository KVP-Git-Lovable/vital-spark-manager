import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseSearch, stringifySearch } from "./searchSerializer";

/**
 * A query value must survive the journey out and back.
 *
 * This file exists because of one afternoon the clinic could not book an
 * appointment. navigate("/appointments?new=1") reached the address bar as
 * new="1", with quotes, and the page comparing it to "1" never matched. Six
 * buttons were broken the same way.
 */

/** What a reader actually does: URLSearchParams over the raw search string. */
const readBack = (search: Record<string, unknown>, key: string) =>
  new URLSearchParams(stringifySearch(search)).get(key);

describe("a query value survives being written and read", () => {
  it("keeps 1 as 1, which is the bug this file is named after", () => {
    // The exact failure: /appointments?new=1&patient_id=...
    const out = stringifySearch({ new: "1", patient_id: "a8939c43-11cd-4176-abaa-40503053a009" });
    expect(out).toBe("?new=1&patient_id=a8939c43-11cd-4176-abaa-40503053a009");
    expect(new URLSearchParams(out).get("new")).toBe("1");
  });

  it("never puts quotes round a value that had none", () => {
    // %22 is a double quote. The old serializer wrapped anything JSON.parse
    // would accept in a pair of them, so 1 went out as "1". A value that
    // contains a quote of its own must still be escaped, so the check is
    // scoped to values that had none to begin with.
    for (const value of ["1", "0", "true", "false", "null", "12.5", "-3", "[1]"]) {
      const out = stringifySearch({ k: value });
      expect(out, value).not.toContain("%22");
      expect(readBack({ k: value }, "k"), value).toBe(value);
    }
  });

  it("escapes a quote the value really does contain, and gives it back", () => {
    for (const value of ['{"a":1}', '"x"']) {
      expect(readBack({ k: value }, "k"), value).toBe(value);
    }
  });

  it("keeps the values that look like JSON and the ones that do not", () => {
    // The old serializer mangled the first group and left the second alone,
    // which is why a URL could be half right and look almost plausible.
    for (const value of ["1", "true", "null", "abc", "a8939c43-11cd", "chandr", ""]) {
      expect(readBack({ k: value }, "k"), JSON.stringify(value)).toBe(value);
    }
  });

  it("carries text that needs escaping, and brings it back unescaped", () => {
    for (const value of ["a b", "a&b", "a=b", "a#b", "a+b", "100%", "ಚಂದ್ರಿಕಾ", "Dr. Vindhya Pai"]) {
      expect(readBack({ k: value }, "k"), value).toBe(value);
    }
  });

  it("writes nothing at all for an empty search", () => {
    // A bare "?" on the end of every URL is noise in the address bar and in
    // the back button's history.
    expect(stringifySearch({})).toBe("");
    expect(stringifySearch({ a: undefined, b: null })).toBe("");
  });

  it("drops a missing value rather than writing the word for it", () => {
    // String(undefined) is "undefined", which every reader would then have to
    // know to filter out.
    const out = stringifySearch({ keep: "yes", gone: undefined, alsoGone: null });
    expect(out).toBe("?keep=yes");
  });

  it("writes a number or a boolean as itself", () => {
    expect(stringifySearch({ page: 2, open: true })).toBe("?page=2&open=true");
  });

  it("reads a search string back into the record it came from", () => {
    const search = { new: "1", patient_id: "abc", q: "a b&c" };
    expect(parseSearch(stringifySearch(search))).toEqual(search);
  });

  it("copes with the search string arriving with or without its ?", () => {
    expect(parseSearch("?a=1&b=2")).toEqual({ a: "1", b: "2" });
    expect(parseSearch("a=1&b=2")).toEqual({ a: "1", b: "2" });
    expect(parseSearch("")).toEqual({});
  });
});

/**
 * Every navigation written in this app, checked against the serializer.
 *
 * The round-trip tests above prove the serializer is right. This proves the
 * app's own links are the kind of thing it is right about - and it keeps
 * proving it for links nobody has written yet, which is the part that stops
 * this happening a second time.
 */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

/** navigate("/x?a=1"), to="/x?a=1", href="/x?a=1" - string literals only. */
const NAV_WITH_QUERY = /(?:navigate\(|(?:to|href)=)[`"']([^`"'\s]*\?[^`"'\s]+)[`"']/g;

describe("the links this app actually writes", () => {
  const found: Array<{ file: string; key: string; value: string }> = [];
  for (const file of sourceFiles("src")) {
    const src = readFileSync(file, "utf8");
    for (const match of src.matchAll(NAV_WITH_QUERY)) {
      const target = match[1] ?? "";
      // In-app targets only: an external URL is the browser's business.
      if (!target.startsWith("/") || target.startsWith("//")) continue;
      const query = target.slice(target.indexOf("?") + 1);
      for (const part of query.split("&")) {
        const [key = "", value = ""] = part.split("=");
        // Template holes (${id}) are filled at run time; the literal half is
        // still worth checking, and a value that is only a hole is skipped.
        // The key has to be a real parameter name, or the regex has caught
        // the tail of an interpolation rather than a query.
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
        if (value.includes("${")) continue;
        found.push({ file, key, value });
      }
    }
  }

  it("finds the navigations it is meant to be guarding", () => {
    // If this ever drops to nothing the regex has rotted and every assertion
    // below is passing over an empty list.
    expect(found.length).toBeGreaterThan(3);
  });

  it("writes every one of them so the page reading it will match", () => {
    for (const { file, key, value } of found) {
      expect(readBack({ [key]: value }, key), `${file}: ${key}=${value}`).toBe(value);
    }
  });
});
