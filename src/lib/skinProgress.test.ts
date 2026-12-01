import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  dueOvernight, measureLabel, orderedPhotos, photoDayCount, progressLabel, readVerdict, skinPairs,
  type PhotoForPairing, type SkinProgressRow,
} from "./skinProgress";

/**
 * The Skin Tracker's automatic figure.
 *
 * This writes an improvement percentage into a patient's record without a
 * clinician choosing the photos, so the tests are about what it REFUSES to
 * write. The clinic's photo table gives automatic pairing nothing to go on -
 * photo_type is 'before' on all 91,530 rows, 94% have no appointment, and a
 * patient averages fifteen photos of different body parts - so the gate that
 * stops a face being compared to a leg is the whole design.
 */

const photo = (id: string, taken_at: string | null): PhotoForPairing =>
  ({ id, photo_url: `https://example.test/${id}.jpg`, taken_at });

describe("ordering the photos", () => {
  it("puts the oldest first, whatever order they arrive in", () => {
    const out = orderedPhotos([
      photo("c", "2026-11-01T10:00:00Z"),
      photo("a", "2026-01-05T10:00:00Z"),
      photo("b", "2026-06-09T10:00:00Z"),
    ]);
    expect(out.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("drops a row with no id or no url rather than pairing against nothing", () => {
    const out = orderedPhotos([
      photo("a", "2026-01-05T10:00:00Z"),
      { id: "", photo_url: "x", taken_at: "2026-02-01T10:00:00Z" },
      { id: "b", photo_url: "", taken_at: "2026-03-01T10:00:00Z" },
    ]);
    expect(out.map((p) => p.id)).toEqual(["a"]);
  });

  it("sorts an undated photo last instead of treating it as the first", () => {
    // taken_at is NOT NULL in the database, so this is a belt-and-braces
    // case - but "first photo" is the baseline of the overall figure, and a
    // null sorting to the front would silently become that baseline.
    const out = orderedPhotos([
      photo("undated", null),
      photo("a", "2026-01-05T10:00:00Z"),
      photo("b", "2026-06-09T10:00:00Z"),
    ]);
    expect(out.map((p) => p.id)).toEqual(["a", "b", "undated"]);
  });
});

describe("choosing the two pairs", () => {
  it("compares first to latest, and previous to latest", () => {
    const pairs = skinPairs([
      photo("first", "2026-01-05T10:00:00Z"),
      photo("mid", "2026-04-02T10:00:00Z"),
      photo("prev", "2026-08-18T10:00:00Z"),
      photo("latest", "2026-11-20T10:00:00Z"),
    ]);
    expect(pairs).toHaveLength(2);
    expect(pairs[0]).toMatchObject({ measure: "overall" });
    expect([pairs[0].before.id, pairs[0].after.id]).toEqual(["first", "latest"]);
    expect(pairs[1]).toMatchObject({ measure: "since_last" });
    expect([pairs[1].before.id, pairs[1].after.id]).toEqual(["prev", "latest"]);
  });

  it("makes one pair, not two identical ones, when there are only two photos", () => {
    // With two photos, first->latest and previous->latest are the same pair.
    // Asking the model twice would pay twice for the same answer, and across
    // 5,678 patients that is a real bill.
    const pairs = skinPairs([
      photo("a", "2026-02-01T10:00:00Z"),
      photo("b", "2026-09-01T10:00:00Z"),
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].measure).toBe("overall");
    expect([pairs[0].before.id, pairs[0].after.id]).toEqual(["a", "b"]);
  });

  it("makes nothing at all from one photo, or none", () => {
    expect(skinPairs([photo("only", "2026-02-01T10:00:00Z")])).toEqual([]);
    expect(skinPairs([])).toEqual([]);
  });

  it("uses the dates, not the order the rows arrived in", () => {
    const pairs = skinPairs([
      photo("latest", "2026-11-20T10:00:00Z"),
      photo("first", "2026-01-05T10:00:00Z"),
      photo("prev", "2026-08-18T10:00:00Z"),
    ]);
    expect([pairs[0].before.id, pairs[0].after.id]).toEqual(["first", "latest"]);
    expect([pairs[1].before.id, pairs[1].after.id]).toEqual(["prev", "latest"]);
  });
});

describe("reading what the AI said", () => {
  const vouched = { comparable: true, overallImprovement: 42.37, summary: "Clearer", metrics: [{ name: "Texture" }] };

  it("keeps a vouched figure, to one decimal place", () => {
    const v = readVerdict(vouched);
    expect(v.comparable).toBe(true);
    expect(v.improvement).toBe(42.4);
    expect(v.reason).toBeNull();
    expect(v.summary).toBe("Clearer");
    expect(v.metrics).toHaveLength(1);
  });

  it("writes no figure when the AI refuses the pair, and keeps its reason", () => {
    const v = readVerdict({
      comparable: false,
      reason: "The first photo shows a face, the second a forearm.",
      overallImprovement: 80,
    });
    expect(v.comparable).toBe(false);
    // The number that arrived anyway is discarded. This is the assertion the
    // whole feature rests on: a score across two body parts never gets stored.
    expect(v.improvement).toBeNull();
    expect(v.reason).toBe("The first photo shows a face, the second a forearm.");
  });

  it("refuses the pair when the AI simply did not vouch for it", () => {
    // Silence is not consent. A reply with a score and no verdict must not be
    // stored as a finding.
    for (const raw of [
      { overallImprovement: 55 },
      { comparable: "yes", overallImprovement: 55 },
      { comparable: null, overallImprovement: 55 },
    ]) {
      const v = readVerdict(raw);
      expect(v.comparable).toBe(false);
      expect(v.improvement).toBeNull();
      expect(v.reason).toMatch(/did not confirm/i);
      // A malformed reply is the service's answer, not its absence. It must
      // not be swallowed by the out-of-date-service case below, or a real
      // bug in the model's output would be reported as a missing deploy.
      expect(v.kind).toBe("reply");
    }
  });

  it("blames the service, not the photographs, when the reply is the ungated shape", () => {
    // What the OLD deployed function returns: a finished analysis that was
    // never asked whether the pair is comparable. Between 27 November and the
    // deploy that followed this was every single reply, and the clinic was
    // told for four days to go and take better photographs.
    const v = readVerdict({
      overallImprovement: 55,
      summary: "Texture is smoother.",
      metrics: [{ name: "Texture", before: 4, after: 6, change: "improved" }],
      details: "...", recommendations: ["..."],
    });
    expect(v.comparable).toBe(false);
    expect(v.improvement).toBeNull();
    expect(v.kind).toBe("service");
    // The one thing this message must never do.
    expect(v.reason).not.toMatch(/photos (do not|cannot)|same area|different/i);
    expect(v.reason).toMatch(/out of date/i);
  });

  it("still calls a refusal from the model a problem with the pair", () => {
    const v = readVerdict({ comparable: false, reason: "A face and a forearm." });
    expect(v.kind).toBe("pair");
    expect(v.reason).toBe("A face and a forearm.");
  });

  it("leaves an accepted pair with no refusal kind at all", () => {
    const v = readVerdict({ comparable: true, overallImprovement: 42, metrics: [] });
    expect(v.comparable).toBe(true);
    expect(v.kind).toBeNull();
  });

  it("refuses a vouched reply that carries no usable number", () => {
    for (const raw of [
      { comparable: true },
      { comparable: true, overallImprovement: "quite a lot" },
      { comparable: true, overallImprovement: null },
    ]) {
      const v = readVerdict(raw);
      expect(v.comparable).toBe(false);
      expect(v.improvement).toBeNull();
      expect(v.reason).toMatch(/no improvement figure/i);
    }
  });

  it("refuses a percentage off the scale it asked for", () => {
    // The existing dialog renders whatever the model emits, unclamped: a
    // "160% improvement" would print on screen today.
    expect(readVerdict({ comparable: true, overallImprovement: 160 }).improvement).toBeNull();
    expect(readVerdict({ comparable: true, overallImprovement: 160 }).reason).toContain("160");
    expect(readVerdict({ comparable: true, overallImprovement: -5 }).improvement).toBeNull();
    // ...and keeps the two legitimate ends of it.
    expect(readVerdict({ comparable: true, overallImprovement: 0 }).improvement).toBe(0);
    expect(readVerdict({ comparable: true, overallImprovement: 0 }).comparable).toBe(true);
    expect(readVerdict({ comparable: true, overallImprovement: 100 }).improvement).toBe(100);
  });

  it("gives a reason of its own when the refusal came with none", () => {
    expect(readVerdict({ comparable: false }).reason).toMatch(/same area/i);
    expect(readVerdict({ comparable: false, reason: "   " }).reason).toMatch(/same area/i);
  });

  it("refuses something that is not an object at all", () => {
    for (const raw of [null, undefined, "", "not json", 7, false]) {
      const v = readVerdict(raw);
      expect(v.comparable).toBe(false);
      expect(v.improvement).toBeNull();
      expect(v.reason).toMatch(/nothing readable/i);
    }
  });

  it("never returns a non-empty metrics list it was not given", () => {
    expect(readVerdict({ comparable: true, overallImprovement: 10, metrics: "nope" }).metrics).toEqual([]);
  });
});

describe("the line on the patient's record", () => {
  const row = (over: Partial<SkinProgressRow> = {}): SkinProgressRow => ({
    measure: "overall", improvement: 42.4, comparable: true,
    not_comparable_reason: null, computed_at: "2026-11-27T04:00:00Z", ...over,
  });

  it("prints the figure as a percentage", () => {
    expect(progressLabel(row())).toBe("42.4% improvement");
    expect(progressLabel(row({ improvement: "0" }))).toBe("0% improvement");
  });

  it("says why it is not comparable, never 0%", () => {
    // A 0% here would be a lie about the same two photos.
    const label = progressLabel(row({
      comparable: false, improvement: null,
      not_comparable_reason: "One photo is of the face, the other a forearm.",
    }));
    expect(label).toBe("One photo is of the face, the other a forearm.");
    expect(label).not.toContain("0%");
  });

  it("falls back to plain words when there is no reason and no figure", () => {
    expect(progressLabel(row({ comparable: false, improvement: null, not_comparable_reason: null })))
      .toBe("Not comparable");
    expect(progressLabel(row({ comparable: true, improvement: null }))).toBe("Not measured yet");
    expect(progressLabel(null)).toBe("Not measured yet");
    expect(progressLabel(undefined)).toBe("Not measured yet");
  });

  it("names the two measures in words a clinician reads", () => {
    expect(measureLabel("overall")).toBe("First photo to latest");
    expect(measureLabel("since_last")).toBe("Since the previous photo");
  });
});

describe("counting a patient's visits", () => {
  it("counts clinic days, not photographs", () => {
    // Five photographs in one afternoon is one visit, and a patient with one
    // visit can never be measured. Counting photographs would say otherwise.
    expect(photoDayCount([
      { taken_at: "2026-11-30T05:00:00Z" },
      { taken_at: "2026-11-30T06:30:00Z" },
      { taken_at: "2026-11-30T09:15:00Z" },
    ])).toBe(1);
  });

  it("uses the clinic's day, not UTC's", () => {
    // 23:00 UTC is 04:30 the NEXT morning in Mangalore, so these two
    // photographs are the same visit - which is the boundary the runner and
    // the queue both use. Counting in UTC would call them two.
    expect(photoDayCount([
      { taken_at: "2026-11-29T23:00:00Z" },
      { taken_at: "2026-11-30T04:00:00Z" },
    ])).toBe(1);

    // And an evening photograph in Mangalore is still that same day.
    expect(photoDayCount([
      { taken_at: "2026-11-30T04:00:00Z" },
      { taken_at: "2026-11-30T16:00:00Z" },
    ])).toBe(1);
  });

  it("counts separate visits separately", () => {
    expect(photoDayCount([
      { taken_at: "2023-07-05T06:00:00Z" },
      { taken_at: "2026-10-28T06:00:00Z" },
      { taken_at: "2026-11-30T06:00:00Z" },
    ])).toBe(3);
  });

  it("ignores a photograph with no date, and an empty list", () => {
    expect(photoDayCount([{ taken_at: null }, { taken_at: "" }])).toBe(0);
    expect(photoDayCount([])).toBe(0);
    expect(photoDayCount(null)).toBe(0);
    expect(photoDayCount(undefined)).toBe(0);
  });

  it("agrees with the runner on what a day is", () => {
    // Three places compute this: here, clinicDay in the edge function, and
    // the queue's `at time zone 'Asia/Kolkata'`. If they drift, the card
    // promises a measurement the queue does not think is due.
    const runner = readFileSync("supabase/functions/skin-progress-run/index.ts", "utf8");
    expect(runner).toMatch(/toLocaleDateString\("en-CA", \{ timeZone: "Asia\/Kolkata" \}\)/);
  });
});

describe("whether tonight's run will reach a patient", () => {
  // The nightly job fires skin-progress-run?today=1, which narrows the queue
  // to patients photographed THAT day. The card told everybody they were
  // "measured overnight", so the clinic expected a figure next morning for a
  // patient whose last visit was months earlier.
  const now = new Date("2026-12-01T10:00:00Z"); // 15:30 in Mangalore

  it("is true when the patient was photographed today", () => {
    expect(dueOvernight([{ taken_at: "2026-12-01T05:00:00Z" }], now)).toBe(true);
  });

  it("is false when their last visit was weeks ago", () => {
    expect(dueOvernight([
      { taken_at: "2026-10-07T06:00:00Z" },
      { taken_at: "2026-11-20T06:00:00Z" },
    ], now)).toBe(false);
  });

  it("uses the clinic's day, so a late-evening visit still counts as today", () => {
    // 19:00 UTC on 30 Nov is 00:30 on 1 December in Mangalore.
    expect(dueOvernight([{ taken_at: "2026-11-30T19:00:00Z" }], now)).toBe(true);
    // And 18:00 UTC on 30 Nov is 23:30 the same evening there - not today.
    expect(dueOvernight([{ taken_at: "2026-11-30T18:00:00Z" }], now)).toBe(false);
  });

  it("reads TODAY as the clinic's day too, not just the photograph's", () => {
    // Late evening UTC is already tomorrow in Mangalore. At 19:00 UTC on the
    // 1st it is 00:30 on the 2nd there, so a photograph taken an hour later
    // is today's for the clinic - and yesterday's by a UTC clock. Checked
    // here because the earlier cases run at an hour where the two agree,
    // which hid the difference entirely.
    const lateUtc = new Date("2026-12-01T19:00:00Z");
    expect(dueOvernight([{ taken_at: "2026-12-01T20:00:00Z" }], lateUtc)).toBe(true);
    // And the clinic's previous day is not today.
    expect(dueOvernight([{ taken_at: "2026-12-01T10:00:00Z" }], lateUtc)).toBe(false);
  });

  it("is false for no photographs at all", () => {
    expect(dueOvernight([], now)).toBe(false);
    expect(dueOvernight(null, now)).toBe(false);
  });
});

describe("the runner, as a piece of source", () => {
  // The edge function cannot be imported here (Deno, remote imports), and it
  // is the thing that actually spends money and writes to a patient record.
  // These assertions hold its safety properties down by reading it.
  const src = readFileSync("supabase/functions/skin-progress-run/index.ts", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

  it("asks the model to judge the pair before scoring it", () => {
    expect(src).toMatch(/"comparable": false/);
    // The property is unchanged: a face against a back is refused, never
    // scored. The wording moved when the prompt started reading a whole
    // history rather than two visits.
    expect(src).toMatch(/no body area appears in two or more visits/i);
    expect(src).toMatch(/Do not score a pair you have refused/i);
    expect(src).toMatch(/across two different body parts is worse than no answer/i);
  });

  it("asks the model to work out which areas appear in which visits", () => {
    // Nothing records which angle a photograph is, nor which treatment it is
    // for, so the model has to read it out of the pictures. Picking by date
    // alone is picking at random - which is how the first run scored 1 of 19.
    expect(src).toMatch(/STEP 1 - WORK OUT WHICH AREAS APPEAR, AND IN WHICH VISITS/);
    expect(src).toMatch(/VISIT \$\{v \+ 1\}/);
    expect(src).toMatch(/beforeVisit/);
    expect(src).toMatch(/afterVisit/);
  });

  it("measures an area across ITS OWN visits, not the patient's first and last", () => {
    // Kiran Shetty's first visit photographs a face and his latest a scalp,
    // so "first to latest" could only ever refuse and his face was never
    // measured at all. Each area is now anchored on the visits that show it.
    expect(src).toMatch(/the EARLIEST visit showing that area against the LATEST visit showing that area/);
    expect(src).toMatch(/This is the area's whole treatment history, not the patient's/);
    expect(src).toMatch(/the two most recent visits showing that area/);
  });

  it("sends a slice of the history rather than three fixed visits", () => {
    expect(src).toMatch(/const VISITS_PER_CALL = \d+;/);
    expect(src).toMatch(/export function pickVisitDays\(/);
    // First, latest and previous are always in - they are what the two
    // measures are anchored on - and the rest is spread, not truncated.
    expect(src).toMatch(/must\.add\(all\[all\.length - 2\]\)/);
    expect(src).toMatch(/spread\(rest, Math\.max\(0, limit - must\.size\)\)/);
  });

  it("fills the spare slots from the MIDDLE of the history, not its edges", () => {
    // sample() takes the endpoints of a list, which is right inside a visit -
    // the wide shot and the close-up both help find a matching view - and
    // exactly wrong across a history, where the ends are already spoken for.
    // Taking the endpoints of what is left picks the visits sitting beside
    // them: Kiran Shetty's two spare slots went to the day AFTER his first
    // visit and three weeks before his previous one, so 2025 and most of
    // 2026 went unseen and his face came back measured across a single day.
    expect(src).toMatch(/function spread<T>\(/);
    expect(src).toMatch(/Math\.floor\(\(\(i \+ 0\.5\) \* items\.length\) \/ limit\)/);
    // sample() stays for photographs within a visit, where the ends are
    // wanted. The two must not be confused again.
    expect(src).toMatch(/sample\(ordered\(byDay\.get\(day\) \?\? \[\]\), SHOTS_PER_VISIT\)/);
  });

  it("drops an area it will not attach to two photographs", () => {
    // An improvement percentage nobody can trace back to two pictures is not
    // a clinical finding. The entry is dropped and its siblings survive;
    // only when nothing survives is the whole comparison refused.
    expect(src).toMatch(/if \(bp === null \|\| ap === null\) return null;/);
    expect(src).toMatch(/no area with a usable improvement figure/i);
    // And a backwards pair is dropped, not scored: it would report a
    // worsening as an improvement, which is the error that gets believed.
    expect(src).toMatch(/bv === null \|\| av === null \|\| bv >= av/);
  });

  it("scores every area it can match, not just the clearest one", () => {
    // A patient is often treated for two things at once - a facial and a
    // hair treatment - and one figure answered neither question.
    expect(src).toMatch(/FOR EACH AREA SEEN IN TWO OR MORE VISITS/i);
    expect(src).toMatch(/const AREA_KEYS = \[/);
    expect(src).toMatch(/const MAX_AREAS = \d+;/);
    // The key is fixed, never the model's own words: "crown of the scalp"
    // and "vertex and mid-scalp" are one region under two names.
    expect(src).toMatch(/function pickAreaKey\(/);
    expect(src).toMatch(/AREA_KEYS as readonly string\[\]\)\.includes\(k\) \? k : "other"/);
  });

  it("will not file two figures under one area", () => {
    expect(src).toMatch(/const key = `\$\{area\.areaKey\}\|\$\{area\.measure\}`/);
    expect(src).toMatch(/if \(seen\.has\(key\)\) continue;/);
  });

  it("caps and spreads the photographs it sends from each visit", () => {
    // The busiest visit in the queue has twenty shots. Sending the first six
    // would send six crops of one lesion and drop the wide frames that make
    // a matching view findable.
    expect(src).toMatch(/const SHOTS_PER_VISIT = \d+;/);
    expect(src).toMatch(/function sample<T>\(/);
    expect(src).toMatch(/Math\.round\(i \* step\)/);
  });

  it("carries the same verdict reader the tests above pin", () => {
    expect(src).toMatch(/r\.comparable !== true/);
    expect(src).toMatch(/value < 0 \|\| value > 100/);
    expect(src).toMatch(/improvement: area\.improvement/);
    expect(src).toMatch(/comparable: verdict\.comparable \? true : false|comparable: true/);
  });

  it("checks the billing latch before the run and between calls", () => {
    expect((src.match(/from\("skin_ai_state"\)\s*\.select/g) ?? []).length).toBeGreaterThanOrEqual(2);
    // ...and trips it itself when the gateway refuses, so a backfill of
    // thousands of calls stops instead of failing thousands of times.
    expect(src).toMatch(/status === 402 \|\| response\.status === 403/);
    expect(src).toMatch(/from\("skin_ai_state"\)\.upsert/);
  });

  it("judges the area rather than the framing, in step with the button", () => {
    // Both prompts carry this rule: neither should throw away a valid pair
    // because one photograph is closer in than the other.
    expect(src).toMatch(/JUDGE THE AREA, NOT THE FRAMING/);
    expect(src).not.toMatch(/views too different to compare/i);
    // What belongs only here: it is told that nothing records which angle
    // each photograph is, which is why it has to choose the pair itself.
    expect(src).toMatch(/NOTHING in their records says which is which/i);
  });

  it("fetches photographs one patient at a time, not in one bulk query", () => {
    // A single .in(patient_id, ...) query hit PostgREST's 1,000-row default:
    // 25 queued patients hold 1,138 photographs between them, and the query
    // was ordered by date across the whole set, so the thousand that came
    // back were the OLDEST. Patients whose photographs are recent got none
    // of their latest visit, built no comparison, and stayed queued in
    // silence. One run reported 25 patients and 4 pairs due.
    expect(src).not.toMatch(/from\("patient_photos"\)[\s\S]{0,160}\.in\("patient_id"/);
    expect(src).toMatch(/from\("patient_photos"\)[\s\S]{0,160}\.eq\("patient_id", patientId\)/);
  });

  it("counts a queued patient that yielded no comparison", () => {
    // That truncation looked like nothing at all from outside. It has a
    // number now.
    expect(src).toMatch(/report\.no_pairs_built \+= 1/);
    expect(src).toMatch(/no_pairs_built: 0,/);
  });

  it("caps each run and takes no instruction from its caller", () => {
    // The nightly job authenticates with the public anon key, so anything the
    // caller could name would be namable by anyone who finds the URL.
    expect(src).toMatch(/PATIENTS_PER_RUN = \d+/);
    expect(src).toMatch(/p_limit: PATIENTS_PER_RUN/);
    expect(src).not.toMatch(/req\.json\(\)/);
    const params = src.match(/searchParams\.get\("[a-z_]+"\)/g) ?? [];
    expect(params).toEqual(['searchParams.get("today")']);
  });

  it("is declared as needing a JWT, rather than inheriting it", () => {
    // This file is full of verify_jwt = false for webhooks. An absence here
    // would later read as "no JWT needed" on a function that spends credits.
    const toml = readFileSync("supabase/config.toml", "utf8");
    expect(toml).toMatch(/\[functions\.skin-progress-run\]\s*\n\s*verify_jwt = true/);
  });

  it("does not retry a 503 the way the interactive function does", () => {
    // skin-analysis retries three times per click, which is right for a
    // clinician waiting and triples the bill in a batch of 11,400 calls.
    expect(src).not.toMatch(/attempt/);
    expect(src).not.toMatch(/for \(let attempt/);
  });

  it("stops starting work before the platform stops it, and says so", () => {
    // The real queue needs 49 gateway calls for its first 25 patients -
    // minutes of work, past both the invocation limit and sf_fire_function's
    // 150s timeout. Same deadline pattern as the sf-import-* functions.
    expect(src).toMatch(/RUN_BUDGET_MS = 90_000/);
    expect(src).toMatch(/const deadline = Date\.now\(\) \+ RUN_BUDGET_MS/);
    expect(src).toMatch(/if \(Date\.now\(\) > deadline\)/);
    expect(src).toMatch(/stopped_early: false/);
    expect(src).toMatch(/report\.stopped_early = true/);
  });

  it("never abandons a pair it has already paid for", () => {
    // The deadline is checked BEFORE the gateway call, never after: stopping
    // mid-call would spend the money and keep nothing, and would leave the
    // queue believing the pair was never asked.
    const beforeCall = src.slice(0, src.indexOf("await fetch("));
    expect(beforeCall).toMatch(/Date\.now\(\) > deadline/);
    const afterCall = src.slice(src.indexOf("await fetch("));
    expect(afterCall).not.toMatch(/Date\.now\(\) > deadline/);
  });

  it("records what it was up to date with, so it is not paid for twice", () => {
    // after_day stopped being able to answer "has this patient been done":
    // an area's figure now ends at the last visit showing THAT area, which
    // for a treatment the patient has moved on from is not their latest
    // visit. Without a separate key such a patient would be due for ever.
    expect(src).toMatch(/computed_for_day: latestDay/);
  });

  it("runs a few gateway calls at once, but only a few", () => {
    expect(src).toMatch(/const POOL = 3;/);
    expect(src).toMatch(/mapPool\(jobs, POOL,/);
  });

  it("writes one row per patient per measure per area, not a pile of history", () => {
    // The key gained the area when a patient stopped being limited to one
    // figure. Keyed on (patient, measure) alone, a second area would
    // overwrite the first and the clinic would see one of their two
    // treatments at random.
    expect(src).toMatch(/onConflict: "patient_id,measure,area_key"/);
  });

  it("files a refusal under one row, with no photographs named", () => {
    // A refusal is about the two VISITS. Pointing it at two arbitrary
    // pictures would say the model looked at those and said no.
    const block = src.slice(src.indexOf("const rows = verdict.comparable"));
    expect(block).toMatch(/area_key: "other"/);
    expect(block).toMatch(/before_photo_id: null/);
  });
});

describe("the queue that decides what is still due", () => {
  const sql = readFileSync("supabase/migrations/20261127170000_the_queue_counts_both_measures.sql", "utf8")
    .replace(/^\s*--.*$/gm, "");

  it("counts the measures recorded, instead of checking only 'overall'", () => {
    // The original checked `measure = 'overall'` alone, so a patient whose
    // run stopped between the two measures looked complete, dropped out of
    // the queue, and never had 'since_last' computed at all.
    expect(sql).toMatch(/select count\(\*\)[\s\S]*?from public\.skin_progress sp/);
    expect(sql).toMatch(/case when pp\.photo_count >= 3 then 2 else 1 end/);
    expect(sql).not.toMatch(/and sp\.measure = 'overall'/);
  });

  it("still measures against the patient's CURRENT latest photo", () => {
    // Otherwise a patient photographed again would never be re-measured.
    expect(sql).toMatch(/sp\.after_photo_id = pp\.latest_photo_id/);
  });

  it("keeps every guard the first version had", () => {
    expect(sql).toMatch(/revoke all on function public\.skin_progress_queue\(integer, boolean\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.skin_progress_queue\(integer, boolean\) to service_role/);
    expect(sql).not.toMatch(/security definer/i);
    expect(sql).toMatch(/limit greatest\(1, least\(coalesce\(p_limit, 25\), 200\)\)/);
    expect(sql).toMatch(/at time zone 'Asia\/Kolkata'/);
  });

  it("changes no signature, so the published build is untouched", () => {
    expect(sql).toMatch(/create or replace function public\.skin_progress_queue\(\s*p_limit integer default 25,\s*p_only_today boolean default false\s*\)/);
    expect(sql).not.toMatch(/drop function/i);
  });
});

describe("the queue, once an area has its own history", () => {
  const sql = readFileSync("supabase/migrations/20261201140000_measure_each_area_over_its_own_history.sql", "utf8")
    .replace(/^\s*--.*$/gm, "");

  it("asks what the patient was last computed FOR, not what a row points at", () => {
    // after_day ends at the last visit showing that one area. For a patient
    // who has moved on to a different treatment that is not their latest
    // visit, so an after_day test would mark them due for ever and pay for
    // them every night.
    expect(sql).toMatch(/sp\.computed_for_day = pp\.latest_day/);
    expect(sql).not.toMatch(/sp\.after_day = pp\.latest_day/);
  });

  it("adds the column without breaking the deployed build", () => {
    expect(sql).toMatch(/add column if not exists computed_for_day date/);
    // Nullable and backfilled: a NOT NULL without a default, or a rename,
    // would break the currently published build before anyone deploys.
    expect(sql).not.toMatch(/computed_for_day date not null/i);
    expect(sql).toMatch(/set computed_for_day = after_day/);
  });

  it("keeps every guard the earlier versions had", () => {
    expect(sql).toMatch(/revoke all on function public\.skin_progress_queue\(integer, boolean\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.skin_progress_queue\(integer, boolean\) to service_role/);
    expect(sql).not.toMatch(/security definer/i);
    expect(sql).toMatch(/limit greatest\(1, least\(coalesce\(p_limit, 25\), 200\)\)/);
    expect(sql).toMatch(/at time zone 'Asia\/Kolkata'/);
    expect(sql).toMatch(/having count\(\*\) >= 2/);
  });
});

describe("the button a clinician actually presses", () => {
  // skin-analysis is the interactive one. It was left ungated while the
  // nightly runner had the gate, so the clinic had two AIs that disagreed
  // about the same two photos - and the one a doctor clicks was the one that
  // would score a face against a forearm.
  const src = readFileSync("supabase/functions/skin-analysis/index.ts", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

  it("judges the pair before scoring it, like the nightly run", () => {
    expect(src).toMatch(/"comparable": false/);
    expect(src).toMatch(/different body areas/i);
    expect(src).toMatch(/Do not score a pair you have refused/i);
    expect(src).toMatch(/must never exceed 100/i);
  });

  it("refuses on the area, not on how the photo was framed", () => {
    // The clinic's own pair - a wide shot of the crown against a close-up of
    // the same bald patch - was being refused. Same area, same patient, two
    // magnifications. Judging the framing instead of the area throws away the
    // before-and-after photographs a clinic naturally takes over months.
    expect(src).toMatch(/JUDGE THE AREA, NOT THE FRAMING/);
    expect(src).toMatch(/zoom, distance, crop, lighting, device or tilt/i);
    expect(src).not.toMatch(/views too different to compare/i);
  });

  it("returns a refusal in the one shape the PUBLISHED build handles well", () => {
    // An edge function changes the instant it is deployed; clinic.quickapp.ai
    // only changes when somebody publishes. The published build does
    // `if (data?.error) throw new Error(data.error)`, so a refusal under
    // `error` becomes a toast with the reason and no figure - correct with no
    // deploy. Any other shape renders "undefined%" in the live clinic.
    expect(src).toMatch(/analysis\.comparable === false/);
    expect(src).toMatch(/JSON\.stringify\(\{ error: reason, comparable: false, reason \}\)/);
  });

  it("never sends a refusal back as an HTTP error", () => {
    // A non-200 would reach the old client as a thrown invoke error with no
    // reason in it, so the clinician would see "Failed to analyze" instead of
    // being told the photos do not match.
    const refusal = src.slice(src.indexOf("analysis.comparable === false"));
    const block = refusal.slice(0, refusal.indexOf("return new Response(JSON.stringify(analysis)"));
    expect(block).not.toMatch(/status:\s*[45]\d\d/);
  });

  it("keeps retrying a 503, because here someone is waiting", () => {
    // The opposite call from the batch runner, and deliberately so: three
    // tries is right for a clinician at a screen and wrong across 11,000
    // calls, where it triples the bill.
    expect(src).toMatch(/attempt < 3/);
  });
});

describe("the dialog that shows the answer", () => {
  const src = readFileSync("src/components/shared/SkinTracker.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

  it("checks the reply rather than trusting it", () => {
    // Shares readVerdict with the runner, so the two cannot drift apart.
    expect(src).toMatch(/import \{ readVerdict[^}]*\} from "@\/lib\/skinProgress"/);
    expect(src).toMatch(/const verdict = readVerdict\(data\)/);
  });

  it("saves nothing to the record when the pair was refused", () => {
    // Slice from runAnalysis to its own saveAiRecord call - saveAiRecord also
    // appears in the import line above, so a bare indexOf returns nothing.
    const start = src.indexOf("const runAnalysis");
    const run = src.slice(start, src.indexOf("saveAiRecord", start));
    expect(run.length).toBeGreaterThan(100);
    expect(run).toMatch(/if \(!verdict\.comparable\) \{[\s\S]*?return;/);
    expect(run).toMatch(/data\?\.comparable === false[\s\S]*?return;/);
  });
});

describe("the migration behind it", () => {
  const sql = readFileSync("supabase/migrations/20261127140000_keep_the_skin_tracker_number.sql", "utf8")
    .replace(/^\s*--.*$/gm, "");

  it("gives every new table the restrictive staff gate", () => {
    for (const table of ["skin_progress", "skin_ai_state"]) {
      expect(sql).toMatch(new RegExp(`create policy signed_in_must_be_staff on public\\.${table}\\s+as restrictive`));
      expect(sql).toMatch(new RegExp(`alter table public\\.${table} enable row level security`));
    }
    // ...and its own policies ask the same question rather than USING (true).
    expect(sql).not.toMatch(/using \(true\)/i);
    expect((sql.match(/\(select public\.is_active_staff\(\)\)/g) ?? []).length).toBeGreaterThanOrEqual(6);
  });

  it("gives the app no way to write or edit a figure", () => {
    // These rows record what an AI said about two specific photos. A
    // clinician editing the number by hand would make it mean nothing.
    // Every non-restrictive policy on the table must be SELECT. "for all"
    // would quietly grant the writes too, which is how this assertion first
    // passed while an all-verbs policy sat on the table.
    const policies = [...sql.matchAll(/create policy\s+(?:"[^"]+"|\S+)\s+on public\.skin_progress\s+(as restrictive\s+)?for (\w+)/gi)];
    expect(policies.length).toBeGreaterThanOrEqual(2);
    for (const [, restrictive, verb] of policies) {
      if (!restrictive) expect(verb.toLowerCase()).toBe("select");
    }
  });

  it("keeps one row per patient per measure", () => {
    expect(sql).toMatch(/unique \(patient_id, measure\)/);
    expect(sql).toMatch(/check \(measure in \('overall', 'since_last'\)\)/);
  });

  it("lets the improvement be NULL, and nothing outside 0-100", () => {
    // NULL is "no answer". A default of 0 would read as "no improvement" on
    // every pair the AI refused.
    expect(sql).toMatch(/improvement numeric check \(improvement is null or \(improvement >= 0 and improvement <= 100\)\)/);
    expect(sql).not.toMatch(/improvement[^,\n]*\bdefault\b/);
  });

  it("keeps the currently published build working, with no deploy", () => {
    // The clinic runs clinic.quickapp.ai, which only changes on a publish,
    // while a migration reaches the same database the moment it is applied.
    expect(sql).not.toMatch(/\balter table\b[\s\S]*?\bdrop column\b/i);
    expect(sql).not.toMatch(/\brename\b/i);
    expect(sql).not.toMatch(/\bdrop table\b/i);
    for (const m of sql.match(/add column[^;]*/gi) ?? []) {
      expect(m).not.toMatch(/not null/i);
    }
  });

  it("hands the queue to the runner alone, and not through a definer", () => {
    expect(sql).toMatch(/revoke all on function public\.skin_progress_queue\(integer, boolean\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.skin_progress_queue\(integer, boolean\) to service_role/);
    // The service key bypasses RLS on its own; a definer here would be a hole
    // through the policies for no benefit.
    expect(sql).not.toMatch(/security definer/i);
  });

  it("schedules the nightly job switched off, because the function is not deployed yet", () => {
    // The journeys scheduler in this codebase was built schedule-ready and
    // left off and forgotten; an active job here would fire nightly at a URL
    // that does not exist until somebody deploys the function from Lovable.
    expect(sql).toMatch(/cron\.schedule\('skin-progress-nightly', '30 21 \* \* \*'/);
    // cron.alter_job, not a direct UPDATE on cron.job: this database refuses
    // that outright, so the obvious statement would fail on apply.
    expect(sql).toMatch(/cron\.alter_job\(\s*job_id := \(select jobid from cron\.job where jobname = 'skin-progress-nightly'\),\s*active := false\)/);
    expect(sql).not.toMatch(/update cron\.job set/);
    // It asks for the day's patients, and passes nothing else.
    expect(sql).toMatch(/sf_fire_function\('skin-progress-run\?today=1'\)/);
  });

  it("caps the queue in the database too, and reads the clinic's day", () => {
    expect(sql).toMatch(/limit greatest\(1, least\(coalesce\(p_limit, 25\), 200\)\)/);
    expect(sql).toMatch(/at time zone 'Asia\/Kolkata'/);
  });
});
