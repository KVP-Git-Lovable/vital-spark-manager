import { describe, it, expect } from "vitest";
import {
  historyForSave,
  newVisitHistory,
  visitHistory,
} from "@/lib/visitHistory";

describe("visitHistory", () => {
  it("shows what was found at this visit", () => {
    expect(visitHistory("Acne since 3 months", "Old standing text")).toBe(
      "Acne since 3 months",
    );
  });

  it("falls back for a visit written before per-visit history existed", () => {
    // Otherwise every prescription in the archive opens with an empty History
    // box and reads as lost data.
    expect(visitHistory(null, "Hypertension, on amlodipine")).toBe(
      "Hypertension, on amlodipine",
    );
    expect(visitHistory(undefined, "Hypertension, on amlodipine")).toBe(
      "Hypertension, on amlodipine",
    );
  });

  it("does NOT fall back when the clinician left it blank today", () => {
    // This is the whole bug: the old text must not come back.
    expect(visitHistory("", "Last visit's history")).toBe("");
  });

  it("is an empty string, never null, when there is nothing anywhere", () => {
    expect(visitHistory(null, null)).toBe("");
    expect(visitHistory(null, undefined)).toBe("");
    expect(visitHistory(undefined, "")).toBe("");
  });
});

describe("historyForSave", () => {
  it("keeps what was typed", () => {
    expect(historyForSave("Seen with rash")).toBe("Seen with rash");
  });

  it("writes an empty string rather than null for an empty box", () => {
    // null would read back as "recorded before the change" and bring the old
    // text back on the next open.
    expect(historyForSave("")).toBe("");
    expect(historyForSave(null)).toBe("");
    expect(historyForSave(undefined)).toBe("");
    expect(historyForSave(null)).not.toBeNull();
  });
});

describe("newVisitHistory", () => {
  it("starts a new prescription with an empty History box", () => {
    expect(newVisitHistory()).toBe("");
  });
});

describe("the round trip", () => {
  it("a box left blank today stays blank tomorrow", () => {
    const saved = historyForSave("");
    expect(visitHistory(saved, "Whatever the patient record still holds")).toBe(
      "",
    );
  });

  it("text written today is what tomorrow's reader sees", () => {
    const saved = historyForSave("Follow-up, lesions resolving");
    expect(visitHistory(saved, "Something else entirely")).toBe(
      "Follow-up, lesions resolving",
    );
  });
});

describe("standingHistoryPatch", () => {
  it("leaves the patient's history alone when the box is empty", async () => {
    const { standingHistoryPatch } = await import("./visitHistory");
    // A new prescription starts empty; saving it must not erase the patient.
    expect(standingHistoryPatch("")).toEqual({});
    expect(standingHistoryPatch("   ")).toEqual({});
    expect(standingHistoryPatch(null)).toEqual({});
    expect(standingHistoryPatch(undefined)).toEqual({});
  });

  it("writes what the doctor typed", async () => {
    const { standingHistoryPatch } = await import("./visitHistory");
    expect(standingHistoryPatch("Acne since 2024")).toEqual({
      medical_history: "Acne since 2024",
    });
  });
});
