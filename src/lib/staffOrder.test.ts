import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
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

describe("the staff pickers ask the database for that order", () => {
  for (const file of [
    "src/components/shared/StaffCombobox.tsx",
    "src/components/appointments/AppointmentDetailSheet.tsx",
    "src/components/appointments/QuickAppointmentDialog.tsx",
    "src/components/surveys/SurveyRecommendations.tsx",
  ]) {
    it(`${file} orders by display_order before the name`, () => {
      const src = readFileSync(file, "utf8");
      // nullsFirst:false matters as much as the column: without it an
      // unplaced person leads the list.
      expect(src).toMatch(/\.order\("display_order", \{ nullsFirst: false \}\)\.order\("first_name"\)/);
    });
  }
});
