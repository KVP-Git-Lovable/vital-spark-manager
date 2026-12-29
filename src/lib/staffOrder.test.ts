import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { byClinicOrder } from "@/lib/staffOrder";

/**
 * The clinic's hierarchy, not the alphabet.
 *
 * Alphabetical put Ashwini first and Vindhya - who owns the clinic - third.
 * The asked-for order is Vindhya, Punya, Ashwini, Swati, and it lives in a
 * column so the clinic can change it without a deploy.
 */
const DOCTORS = [
  { first_name: "Dr Ashwini", display_order: 3 },
  { first_name: "Dr Swati", display_order: 4 },
  { first_name: "Dr Vindhya", display_order: 1 },
  { first_name: "Dr. Punya", display_order: 2 },
];

describe("byClinicOrder", () => {
  it("puts the doctors in the order the clinic asked for", () => {
    expect([...DOCTORS].sort(byClinicOrder).map((d) => d.first_name))
      .toEqual(["Dr Vindhya", "Dr. Punya", "Dr Ashwini", "Dr Swati"]);
  });

  it("puts anyone unplaced last, not first", () => {
    // The trap: null coerced to 0 would put every new joiner above the owner.
    const withNew = [...DOCTORS, { first_name: "Dr Aaaa", display_order: null }];
    expect(withNew.sort(byClinicOrder).map((d) => d.first_name).at(-1)).toBe("Dr Aaaa");
  });

  it("falls back to the name when two people share a rank", () => {
    const tied = [
      { first_name: "Zara", display_order: 2 },
      { first_name: "Amit", display_order: 2 },
    ];
    expect(tied.sort(byClinicOrder).map((d) => d.first_name)).toEqual(["Amit", "Zara"]);
  });

  it("orders unplaced people among themselves by name", () => {
    const none = [
      { first_name: "Zara", display_order: null },
      { first_name: "Amit", display_order: null },
    ];
    expect(none.sort(byClinicOrder).map((d) => d.first_name)).toEqual(["Amit", "Zara"]);
  });
});

describe("every staff list asks the database for that order", () => {
  // Enumerated rather than listed by hand: the first attempt at this named
  // four files, and the dropdown the clinic was actually looking at - the New
  // Appointment dialog on the Appointments page - was not one of them. There
  // were nineteen.
  const files = execSync(
    `grep -rl 'from("staff")' --include=*.ts --include=*.tsx src/`,
    { encoding: "utf8" },
  ).split("\n").filter((f) => f && !f.includes(".test."));

  it("finds the staff queries at all", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files)("%s orders by display_order before the name", (file) => {
    const src = readFileSync(file, "utf8");
    // Only the queries that sort people by name are in scope; a file may read
    // staff without listing them.
    const byName = [...src.matchAll(/from\("staff"\)(?:(?!from\(").)*?\.order\("first_name"\)/gs)];
    for (const m of byName) {
      // nullsFirst:false matters as much as the column: without it an
      // unplaced person leads the list.
      expect(m[0], file).toMatch(/\.order\("display_order", \{ nullsFirst: false \}\)\.order\("first_name"\)/);
    }
  });
});
