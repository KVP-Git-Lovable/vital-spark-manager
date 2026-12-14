import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { describe, it, expect } from "vitest";

/**
 * An edge function must be deployable, and nothing else checks that.
 *
 * knowledge-translate sat at 404 for weeks while every other function answered.
 * Its code was written, its config.toml entry was there, the secret it needed
 * was already set - and it could not be deployed, because of one import:
 *
 *   import { createResponsesCall } from "../knowledge-ai/responses.ts";
 *
 * A deploy bundles a function's own directory plus _shared. It does not reach
 * into a SIBLING FUNCTION's directory, because that directory is its own
 * deployable unit. The import typechecked, read perfectly, and had no
 * deployable form. The clinic saw "Failed to fetch" on every Translate button.
 *
 * tsconfig.json covers src/ only, so none of this is typechecked at all, and
 * the mocked suite never executes a Deno file. Two cheap reads of the source
 * close the gap:
 *
 *   1. No function imports from another function's directory.
 *   2. Every relative import actually points at a file that exists.
 *
 * The second one caught a real break while the first was being fixed: moving
 * the gateway into _shared left its own "./run-id.ts" pointing at nothing.
 */

const FUNCTIONS = "supabase/functions";
const SHARED = "_shared";

/** Every .ts file under supabase/functions, with its path from the repo root. */
function functionSources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts")) out.push(full);
    }
  };
  if (existsSync(FUNCTIONS)) walk(FUNCTIONS);
  return out;
}

/** The relative specifiers a file imports or re-exports. */
function relativeImports(source: string): string[] {
  const hits: string[] = [];
  const re = /(?:from|import)\s*\(?\s*["'](\.[^"']*)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) hits.push(m[1]);
  return hits;
}

/** Which function directory a file belongs to, or null for _shared and loose files. */
function owningFunction(file: string): string | null {
  const parts = relative(FUNCTIONS, file).split("/");
  if (parts.length < 2) return null;
  return parts[0] === SHARED ? null : parts[0];
}

describe("edge functions can actually be deployed", () => {
  it("never imports from another function's directory", () => {
    const offenders: string[] = [];
    for (const file of functionSources()) {
      const owner = owningFunction(file);
      if (!owner) continue;
      for (const spec of relativeImports(readFileSync(file, "utf8"))) {
        if (!spec.startsWith("../")) continue;
        const target = relative(FUNCTIONS, resolve(dirname(file), spec));
        const targetDir = target.split("/")[0];
        // Up into _shared is the supported way to share. Up into a sibling
        // function is not deployable, however well it reads.
        if (targetDir !== SHARED) {
          offenders.push(`${file}  ->  ${spec}   (put it in ${FUNCTIONS}/${SHARED}/ instead)`);
        }
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("points every relative import at a file that exists", () => {
    const broken: string[] = [];
    for (const file of functionSources()) {
      for (const spec of relativeImports(readFileSync(file, "utf8"))) {
        const target = resolve(dirname(file), spec);
        const ok = existsSync(target) && statSync(target).isFile();
        if (!ok) broken.push(`${file}  ->  ${spec}`);
      }
    }
    expect(broken, broken.join("\n")).toEqual([]);
  });

  it("is actually reading the functions, so a silent pass means something", () => {
    // A guard that quietly scans nothing is worse than no guard.
    const files = functionSources();
    expect(files.length).toBeGreaterThan(20);
    expect(files.some((f) => f.includes("knowledge-translate"))).toBe(true);
    expect(files.some((f) => f.includes(`${SHARED}/knowledge-responses.ts`))).toBe(true);
  });
});
