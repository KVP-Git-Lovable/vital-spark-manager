import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  bestAreaByPatient, gateRating, summariseRecommendation, visitSpan, TOP_PATIENT_COUNT,
} from "./serviceRecommendation";
import type { ServiceUsageRow } from "./serviceUsage";

/**
 * What a service may say about its own patients.
 *
 * Two of these numbers are the kind that get quoted back at a clinic, so the
 * tests that matter are the ones proving what is WITHHELD: an average over two
 * responses, and an improvement figure dressed up as something this service
 * caused.
 */

const visit = (over: Partial<ServiceUsageRow> = {}): ServiceUsageRow => ({
  appointmentId: "ap1",
  patientId: "p1",
  patientName: "Asha Rao",
  startTime: "2026-06-01T04:00:00Z",
  doctorId: "d1",
  doctorName: "Dr Pai",
  value: 2000,
  rating: 5,
  ...over,
});

const SETTINGS = { minResponses: 5, minRating: 0 };

describe("the patients who have had a service", () => {
  it("counts a returning patient once, and their visits separately", () => {
    const out = summariseRecommendation([
      visit({ appointmentId: "a1" }),
      visit({ appointmentId: "a2" }),
      visit({ appointmentId: "a3", patientId: "p2", patientName: "Rahul K" }),
    ], [], SETTINGS);
    expect(out.patients).toBe(2);
    expect(out.visits).toBe(3);
    expect(out.topPatients.find((p) => p.patientId === "p1")?.visits).toBe(2);
  });

  it("never merges the walk-ins who have no patient id", () => {
    // Two different people with no id must not become one person with two
    // visits in a panel that names and pictures them.
    const out = summariseRecommendation([
      visit({ appointmentId: "a1", patientId: null, patientName: "Walk-in" }),
      visit({ appointmentId: "a2", patientId: null, patientName: "Another" }),
    ], [], SETTINGS);
    expect(out.topPatients).toEqual([]);
  });

  it("reports when each patient first and last had it", () => {
    const out = summariseRecommendation([
      visit({ appointmentId: "a1", startTime: "2026-03-01T04:00:00Z" }),
      visit({ appointmentId: "a2", startTime: "2026-09-01T04:00:00Z" }),
      visit({ appointmentId: "a3", startTime: "2026-06-01T04:00:00Z" }),
    ], [], SETTINGS);
    const p = out.topPatients[0];
    expect(p.firstVisit).toBe("2026-03-01T04:00:00Z");
    expect(p.lastVisit).toBe("2026-09-01T04:00:00Z");
  });

  it("shows at most five", () => {
    const rows = Array.from({ length: 9 }, (_, i) =>
      visit({ appointmentId: `a${i}`, patientId: `p${i}`, patientName: `Patient ${i}` }));
    expect(summariseRecommendation(rows, [], SETTINGS).topPatients).toHaveLength(TOP_PATIENT_COUNT);
  });
});

describe("withholding an average nobody should quote", () => {
  const rated = (count: number, rating: number) =>
    Array.from({ length: count }, (_, i) =>
      visit({ appointmentId: `a${i}`, patientId: `p${i}`, rating }));

  it("hides an average resting on too few responses", () => {
    const out = summariseRecommendation(rated(2, 5), [], { minResponses: 5, minRating: 0 });
    expect(out.ratingWithheld).toBe("too_few");
    expect(out.ratedCount).toBe(2);
  });

  it("shows it once there are enough", () => {
    const out = summariseRecommendation(rated(5, 4), [], { minResponses: 5, minRating: 0 });
    expect(out.ratingWithheld).toBeNull();
    expect(out.avgRating).toBe(4);
  });

  it("hides one that is below the clinic's bar", () => {
    const out = summariseRecommendation(rated(6, 3), [], { minResponses: 5, minRating: 4 });
    expect(out.ratingWithheld).toBe("below_threshold");
  });

  it("calls one response too few before it calls it good", () => {
    // A single 5.0 is not "above the bar", it is not an average. The panel
    // must say which rule hid it, and this is the honest one.
    expect(gateRating(5, 1, { minResponses: 5, minRating: 4 })).toBe("too_few");
  });

  it("treats a minimum of zero as a minimum of one", () => {
    // Nothing is an average over no responses, whatever an admin types. The
    // case that matters is a figure arriving WITH a count of zero: without the
    // floor, "0 < 0" is false and the panel prints an average of nothing.
    expect(gateRating(5, 0, { minResponses: 0, minRating: 0 })).toBe("too_few");
    expect(gateRating(null, 0, { minResponses: 0, minRating: 0 })).toBe("too_few");
    expect(gateRating(5, 1, { minResponses: 0, minRating: 0 })).toBeNull();
  });

  it("reports the rated count even while the average is hidden", () => {
    // So the panel can say "4 ratings, not enough to average" rather than
    // leaving a doctor wondering whether anybody answered.
    const out = summariseRecommendation(rated(4, 5), [], { minResponses: 5, minRating: 0 });
    expect(out.ratedCount).toBe(4);
    expect(out.avgRating).not.toBeNull();
    expect(out.ratingWithheld).toBe("too_few");
  });
});

describe("each patient's best measured area", () => {
  it("takes the best area rather than averaging unrelated ones", () => {
    // A patient treated for scalp and face has a figure for each. Averaging
    // them answers neither question; the best is what a doctor points at.
    const best = bestAreaByPatient([
      { patient_id: "p1", improvement: 20, area_key: "scalp", comparable: true },
      { patient_id: "p1", improvement: 65, area_key: "face", comparable: true },
    ]);
    expect(best.get("p1")).toMatchObject({ improvement: 65, area: "face" });
  });

  it("carries the photographs the figure was measured from", () => {
    // The panel used to show whichever photo was most recent, which is how a
    // face card ended up beside a percentage measured on a hand.
    const best = bestAreaByPatient([
      { patient_id: "p1", improvement: 40, area_key: "Face", comparable: true,
        before_photo_id: "b1", after_photo_id: "a1" },
    ]);
    expect(best.get("p1")).toMatchObject({
      beforePhotoId: "b1", afterPhotoId: "a1", areaKey: "face",
    });
  });

  it("takes the photographs from the WINNING area, not a losing one", () => {
    const best = bestAreaByPatient([
      { patient_id: "p1", improvement: 20, area_key: "hand", comparable: true,
        before_photo_id: "lose-b", after_photo_id: "lose-a" },
      { patient_id: "p1", improvement: 80, area_key: "face", comparable: true,
        before_photo_id: "win-b", after_photo_id: "win-a" },
    ]);
    expect(best.get("p1")).toMatchObject({ afterPhotoId: "win-a", areaKey: "face" });
  });

  it("reports no photograph rather than a wrong one when the figure has none", () => {
    const best = bestAreaByPatient([{ patient_id: "p1", improvement: 40, comparable: true }]);
    expect(best.get("p1")).toMatchObject({ beforePhotoId: null, afterPhotoId: null });
  });

  it("prefers the model's own words for the area", () => {
    const best = bestAreaByPatient([
      { patient_id: "p1", improvement: 40, area_key: "face", matched_area: "left cheek pigmentation", comparable: true },
    ]);
    expect(best.get("p1")?.area).toBe("left cheek pigmentation");
  });

  it("drops a refusal rather than reading it as no change", () => {
    // comparable false means the AI would not compare the photographs. That
    // is not a zero, and a zero would drag the service's average down.
    const best = bestAreaByPatient([
      { patient_id: "p1", improvement: null, comparable: false, area_key: "other" },
    ]);
    expect(best.size).toBe(0);
  });

  it("drops a refusal even when it carries a number", () => {
    // The column permits a figure beside comparable = false - nothing in the
    // database stops it - so the guard has to stand on its own rather than
    // lean on the improvement happening to be null.
    const best = bestAreaByPatient([
      { patient_id: "p1", improvement: 90, comparable: false, area_key: "face" },
    ]);
    expect(best.size).toBe(0);
  });

  it("keeps the best area, not whichever arrived first", () => {
    const best = bestAreaByPatient([
      { patient_id: "p1", improvement: 70, area_key: "face", comparable: true },
      { patient_id: "p1", improvement: 20, area_key: "scalp", comparable: true },
    ]);
    expect(best.get("p1")?.improvement).toBe(70);
  });

  it("copes with rubbish", () => {
    for (const bad of [null, undefined, {}, "rows", [null], [{}]]) {
      expect(bestAreaByPatient(bad).size).toBe(0);
    }
  });

  it("reads a numeric string, which is how Postgres sends a numeric", () => {
    expect(bestAreaByPatient([{ patient_id: "p1", improvement: "42.5", comparable: true }]).get("p1")?.improvement)
      .toBe(42.5);
  });
});

describe("the improvement figure", () => {
  const progress = [
    { patient_id: "p1", improvement: 60, area_key: "face", comparable: true },
    { patient_id: "p2", improvement: 40, area_key: "scalp", comparable: true },
  ];

  it("averages only the patients who have had this service", () => {
    // p3 has been measured but never had this service, so it must not count.
    const out = summariseRecommendation(
      [visit({ appointmentId: "a1", patientId: "p1" }), visit({ appointmentId: "a2", patientId: "p2" })],
      [...progress, { patient_id: "p3", improvement: 100, comparable: true }],
      SETTINGS);
    expect(out.avgImprovement).toBe(50);
    expect(out.measuredPatients).toBe(2);
  });

  it("says how few patients it rests on", () => {
    // Three people and ninety people must not look the same on the screen.
    const out = summariseRecommendation(
      [visit({ appointmentId: "a1", patientId: "p1" }), visit({ appointmentId: "a2", patientId: "p9" })],
      progress, SETTINGS);
    expect(out.measuredPatients).toBe(1);
    expect(out.patients).toBe(2);
  });

  it("is null, not zero, when nobody has been measured", () => {
    const out = summariseRecommendation([visit()], [], SETTINGS);
    expect(out.avgImprovement).toBeNull();
    expect(out.measuredPatients).toBe(0);
  });

  it("carries the area on each patient, never the service", () => {
    const out = summariseRecommendation([visit({ patientId: "p1" })], progress, SETTINGS);
    expect(out.topPatients[0].area).toBe("face");
  });
});

describe("who gets shown first", () => {
  it("puts a measured patient above an unmeasured one", () => {
    const out = summariseRecommendation([
      visit({ appointmentId: "a1", patientId: "unmeasured", patientName: "Aaa", rating: 5 }),
      visit({ appointmentId: "a2", patientId: "measured", patientName: "Zzz", rating: 3 }),
    ], [{ patient_id: "measured", improvement: 30, comparable: true }], SETTINGS);
    expect(out.topPatients[0].patientId).toBe("measured");
  });

  it("orders by improvement, not by name or rating", () => {
    const out = summariseRecommendation([
      visit({ appointmentId: "a1", patientId: "low", patientName: "Aaa", rating: 5 }),
      visit({ appointmentId: "a2", patientId: "high", patientName: "Zzz", rating: 1 }),
    ], [
      { patient_id: "low", improvement: 10, comparable: true },
      { patient_id: "high", improvement: 90, comparable: true },
    ], SETTINGS);
    expect(out.topPatients.map((p) => p.patientId)).toEqual(["high", "low"]);
  });

  it("falls back to the rating, then the visits, then the name", () => {
    // The names run AGAINST the visit counts on purpose. With Amy holding the
    // two visits, sorting by name alone produced the same answer and the test
    // proved nothing about the visit tiebreak.
    const out = summariseRecommendation([
      visit({ appointmentId: "a1", patientId: "p1", patientName: "Zed", rating: 4 }),
      visit({ appointmentId: "a2", patientId: "p1", patientName: "Zed", rating: 4 }),
      visit({ appointmentId: "a3", patientId: "p2", patientName: "Amy", rating: 4 }),
      visit({ appointmentId: "a4", patientId: "p3", patientName: "Bob", rating: 5 }),
    ], [], SETTINGS);
    // Bob rated highest; Zed and Amy tie on rating so Zed's two visits win.
    expect(out.topPatients.map((p) => p.patientName)).toEqual(["Bob", "Zed", "Amy"]);
  });
});

describe("how long they have been coming", () => {
  it("says it in words a card can print", () => {
    expect(visitSpan("2026-01-01T00:00:00Z", "2026-01-20T00:00:00Z")).toBe("within a month");
    // Across a month boundary but short of a full month: the 5th has not
    // reached the 20th. Counting bare month numbers calls this "1 month".
    expect(visitSpan("2026-01-20T00:00:00Z", "2026-02-05T00:00:00Z")).toBe("within a month");
    expect(visitSpan("2026-01-01T00:00:00Z", "2026-02-05T00:00:00Z")).toBe("over 1 month");
    expect(visitSpan("2026-01-01T00:00:00Z", "2026-07-01T00:00:00Z")).toBe("over 6 months");
    expect(visitSpan("2024-01-01T00:00:00Z", "2026-01-01T00:00:00Z")).toBe("over 2 years");
    expect(visitSpan("2025-01-01T00:00:00Z", "2026-04-01T00:00:00Z")).toBe("over 1y 3m");
  });

  it("says nothing rather than something wrong", () => {
    expect(visitSpan(null, "2026-01-01T00:00:00Z")).toBeNull();
    expect(visitSpan("2026-01-01T00:00:00Z", null)).toBeNull();
    expect(visitSpan("not a date", "2026-01-01T00:00:00Z")).toBeNull();
  });
});

describe("keeping the masked list and the named testimonials apart", () => {
  const visits = [
    visit({ appointmentId: "a1", patientId: "quoted", patientName: "Harshitha Shetty" }),
    visit({ appointmentId: "a2", patientId: "anon", patientName: "Kavitha Rao" }),
  ];

  it("leaves out a patient whose testimonial is on the same screen", () => {
    // "Ha****, left cheek, 92%" sitting above "Harshitha Shetty" in her own
    // testimonial is not anonymised - it hands the reader the key.
    const out = summariseRecommendation(visits, [], { ...SETTINGS, excludePatientIds: ["quoted"] });
    expect(out.topPatients.map((p) => p.patientId)).toEqual(["anon"]);
  });

  it("still counts them in the totals", () => {
    // They did have the treatment. Only the card goes, not the patient.
    const out = summariseRecommendation(visits, [], { ...SETTINGS, excludePatientIds: ["quoted"] });
    expect(out.patients).toBe(2);
    expect(out.visits).toBe(2);
  });

  it("keeps everybody when nothing is excluded", () => {
    expect(summariseRecommendation(visits, [], SETTINGS).topPatients).toHaveLength(2);
    expect(summariseRecommendation(visits, [], { ...SETTINGS, excludePatientIds: [] }).topPatients).toHaveLength(2);
  });

  it("still counts an excluded patient's improvement", () => {
    // The figure covers the patients who had the service, and they did.
    const out = summariseRecommendation(visits,
      [{ patient_id: "quoted", improvement: 90, comparable: true },
       { patient_id: "anon", improvement: 50, comparable: true }],
      { ...SETTINGS, excludePatientIds: ["quoted"] });
    expect(out.avgImprovement).toBe(70);
    expect(out.measuredPatients).toBe(2);
  });
});

describe("the query that feeds all of this", () => {
  /**
   * Read as source text, which is the only thing that would have caught the
   * bug it exists for.
   *
   * bestAreaByPatient was extended to carry each figure's two photographs and
   * its classified area, and every unit test passed - because they hand it
   * those fields directly. The visual harness passed too, because its stub
   * supplied them. The actual skin_progress select did not ask for them, so in
   * the real app every card resolved to no photograph and fell back to
   * initials. Nothing in a mocked suite can see a missing column.
   */
  const panel = () =>
    readFileSync("src/components/services/ServiceRecommendationTab.tsx", "utf8")
      .replace(/^\s*\/\/.*$/gm, "");

  it("asks for the columns the mapping reads", () => {
    const select = /\.select\("([^"]*patient_id[^"]*improvement[^"]*)"\)/.exec(panel())?.[1] ?? "";
    for (const column of ["area_key", "matched_area", "before_photo_id", "after_photo_id"]) {
      expect(select).toContain(column);
    }
  });

  it("asks for the photo rows by id, not for each patient's latest", () => {
    // The earlier version fetched every photo for every patient and took the
    // most recent, which paired a hand's percentage with a photo of a face.
    const src = panel();
    expect(src).toMatch(/from\("patient_photos"\)\s*\.select\("id,photo_url"\)\.in\("id", cardPhotoIds\)/);
  });

  it("fetches both halves of the comparison, not only the after", () => {
    // beforePhotoId was carried through every layer and then dropped here, so
    // the card could only show what somebody looked like afterwards. A single
    // "after" says a treatment happened; the pair is what shows what it did.
    const src = panel();
    // Scoped to the cardPhotoIds block. A lazy match across the whole file
    // would be satisfied by the preparation loop further down, and pass
    // happily while this query had gone back to the after alone.
    const block = src.slice(src.indexOf("cardPhotoIds"), src.indexOf("toPrepare"));
    expect(block).toMatch(/flatMap\(\(p\) => \[p\.beforePhotoId, p\.afterPhotoId\]\)/);
  });

  it("prepares both halves of a comparison, not only the after", () => {
    // The pair is all-or-nothing, so covering or framing only the after would
    // leave every comparison permanently half-ready and therefore permanently
    // withheld - which is indistinguishable, on screen, from being broken.
    const src = panel();
    const block = src.slice(src.indexOf("toPrepare"));
    expect(block).toMatch(/for \(const id of \[p\.beforePhotoId, p\.afterPhotoId\]\)/);
  });

  it("asks for a frame for every photograph, not only the faces", () => {
    // A neck pair needs no cover but still has to be framed on the treated
    // area, and the clinic hides a pair until it is framed. Filtering to
    // faces here would hide every hand and neck comparison for ever.
    const src = panel();
    const block = src.slice(src.indexOf("toPrepare"), src.indexOf("usePhotoPreparation(toPrepare)"));
    expect(block).not.toMatch(/\.filter\([^)]*photoDisclosure/);
    expect(block).toMatch(/needsMask = photoDisclosure\(p\.areaKey\) === "mask"/);
  });

  it("does not show the after photograph twice in one card", () => {
    // The 56px mark IS the after photo. With the comparison right below it,
    // the same picture appeared twice and read as a rendering fault.
    const src = panel();
    expect(src).toMatch(/photoUrl=\{pair \? null : shown\}/);
  });

  it("decides the pair through photoDisclosure, never in the card", () => {
    // photoDisclosure.ts is the one place that rule may live. A card that
    // reached its own conclusion is how an unmasked face reaches a stranger.
    const src = panel();
    expect(src).toContain("disclosedPair(patient.areaKey");
    expect(src).not.toMatch(/areaKey === "face"/);
  });
});
