import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { isDoctorRole } from "@/lib/staffAccess";

/**
 * A name match that broke the moment the clinic made its own role.
 *
 * Knowledge-article editing was gated on roleName === "doctor". Scoping one
 * doctor to her own patients needed a role of her own, "Doctor (own
 * patients)", and that string is not "doctor" - so she quietly lost an
 * ability every other doctor has.
 */
describe("isDoctorRole", () => {
  it("accepts the role the clinic already had", () => {
    expect(isDoctorRole("Doctor")).toBe(true);
    expect(isDoctorRole("doctor")).toBe(true);
    expect(isDoctorRole("  DOCTOR  ")).toBe(true);
  });

  it("accepts a scoped or qualified doctor role", () => {
    expect(isDoctorRole("Doctor (own patients)")).toBe(true);
    expect(isDoctorRole("Senior Doctor")).toBe(true);
    expect(isDoctorRole("Doctor - new patients")).toBe(true);
  });

  it("refuses a referring doctor, who is not clinic staff", () => {
    expect(isDoctorRole("Referring Doctor")).toBe(false);
    expect(isDoctorRole("Referral Doctor")).toBe(false);
  });

  it("refuses every other role the clinic has", () => {
    for (const r of ["Admin", "Nurse", "Therapist", "Receptionist", "Pharmacist", "Manager"]) {
      expect(isDoctorRole(r), r).toBe(false);
    }
  });

  it("refuses a word that merely contains doctor", () => {
    expect(isDoctorRole("Doctorate Student")).toBe(false);
  });

  it("refuses nothing at all", () => {
    expect(isDoctorRole(null)).toBe(false);
    expect(isDoctorRole(undefined)).toBe(false);
    expect(isDoctorRole("")).toBe(false);
  });
});

describe("the three screens use it", () => {
  for (const file of [
    "src/components/knowledge/ArticleEngagement.tsx",
    "src/pages/KnowledgeArticleDetail.tsx",
    "src/pages/KnowledgeArticles.tsx",
  ]) {
    it(`${file} no longer compares the role name itself`, () => {
      const src = readFileSync(file, "utf8");
      expect(src).toMatch(/isDoctorRole\(staffProfile\?\.roleName\)/);
      expect(src).not.toMatch(/roleName\?\.toLowerCase\(\) === "doctor"/);
    });
  }
});
