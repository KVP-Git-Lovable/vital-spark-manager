import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { PATIENTS_LOOKUP_KEY } from "./patientsLookup";

/**
 * Nothing may read the whole patients register while a screen is opening.
 *
 * It is 28,178 rows and fetchAll pages at a thousand, so reading it is about
 * thirty sequential round trips. Three screens used to do it on mount - the
 * Appointments page, the Billing page and the New Prescription dialog - and
 * queries are held for only a minute, so going back to any of them did it all
 * again. The clinic reported it as every module being slow every time, and the
 * New Prescription button worst of all.
 *
 * supabasePaginate.ts had already written the warning down: "an unbounded
 * fetch over a large table is a long line of sequential requests that looks to
 * the user like the page has hung." Three callers passed no cap anyway, which
 * is why this is a test and not a comment.
 *
 * Asserted against the source. These files are 2,000-4,000 lines with
 * Supabase, router and query dependencies; mounting them to count requests
 * would be slow and brittle in a way that invites deletion, and the house
 * already guards tab order and edge-function imports exactly like this.
 */

const SCREENS = [
  "src/pages/Appointments.tsx",
  "src/pages/Billing.tsx",
  "src/components/procedures/ProcedureFormDialog.tsx",
];

/** The one module allowed to read the register, and only on demand. */
const LOOKUP_MODULE = "src/lib/patientsLookup.ts";

const read = (p: string) => readFileSync(p, "utf8");

describe("the patients register is never read on open", () => {
  for (const path of SCREENS) {
    it(`${path}: does not page the whole patients table`, () => {
      const src = read(path);
      // fetchAll + from("patients") in the same file is the shape that cost
      // thirty round trips. The lookup module is where that now lives.
      const pagesPatients = /fetchAll[\s\S]{0,400}?from\("patients"\)/.test(src);
      expect(pagesPatients, `${path} pages the whole patients table again`).toBe(false);
    });

    it(`${path}: does not hold an eager patients-list query`, () => {
      // The three screens shared this key and all fetched it on mount.
      const src = read(path);
      expect(src).not.toContain('queryKey: ["patients-list"]');
    });
  }

  it("the lookup module is the one place that may read it", () => {
    const src = read(LOOKUP_MODULE);
    expect(src).toMatch(/fetchAll[\s\S]{0,400}?from\("patients"\)/);
    // And only through fetchQuery, so it is pulled when somebody dictates
    // rather than when a screen mounts.
    expect(src).toContain("fetchQuery");
  });

  it("keeps the key the screens already shared, so one read serves both", () => {
    expect([...PATIENTS_LOOKUP_KEY]).toEqual(["patients-list"]);
  });

  it("is actually reading the files, so a silent pass means something", () => {
    // A guard that quietly scans nothing is worse than no guard.
    for (const path of [...SCREENS, LOOKUP_MODULE]) {
      expect(read(path).length, `${path} is empty or missing`).toBeGreaterThan(500);
    }
  });
});

/**
 * Visit Type sits at the bottom of the form on both prescription screens.
 *
 * It was at the bottom when writing a new procedure and at the top when
 * reopening a saved one - two components written at different times, with
 * nothing pinning the order. The clinic noticed; no test did.
 */
describe("where Visit Type sits", () => {
  const SCREENS_WITH_VISIT_TYPE = [
    ["New Prescription", "src/components/procedures/ProcedureFormDialog.tsx"],
    ["Prescription detail", "src/components/procedures/ProcedureDetailSheet.tsx"],
  ] as const;

  for (const [screen, path] of SCREENS_WITH_VISIT_TYPE) {
    it(`${screen}: Visit Type comes after the medications section`, () => {
      const src = read(path);
      // The HEADINGS, not the bare words. Matching "Products/Medications"
      // anywhere found a comment 1,200 lines above the section it describes,
      // which made this assertion vacuous - it passed with Visit Type in the
      // wrong place, and a deliberate mutation proved it.
      const visitType = src.search(/\/>\s*Visit Type|>Visit Type</);
      const medications = src.search(/\/>\s*Products\/Medications/);
      expect(visitType, `no Visit Type heading in ${path}`).toBeGreaterThan(-1);
      expect(medications, `no medications heading in ${path}`).toBeGreaterThan(-1);
      expect(visitType).toBeGreaterThan(medications);
    });
  }
});
