import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

/**
 * The Skin Tracker, run without a clinician clicking.
 *
 * It picks its own work, reads a slice of each patient's photographic history
 * through the Lovable gateway, and writes an improvement % into skin_progress
 * for every body area it can measure - each one across the visits that
 * actually show it, rather than across the patient's first and last visit.
 *
 * ── The one thing this function exists to get right ──
 *
 * Nothing in the photo table says what part of a person a photo shows:
 * photo_type is 'before' on all 91,530 rows, only 808 have a perceptual hash,
 * 94% have no appointment, and a patient averages fifteen photos. So an
 * automatic "first versus latest" will often be a face against a leg, and a
 * confident improvement percentage computed across those would be a made-up
 * number in a medical record.
 *
 * The model is therefore asked to JUDGE THE PAIR BEFORE SCORING IT, and a
 * pair it will not vouch for is written with comparable = false, the reason it
 * gave, and improvement left NULL. Nothing here will write a score the model
 * did not vouch for - see readVerdict.
 *
 * ── Why it takes no instructions from its caller ──
 *
 * The nightly job authenticates through public.sf_fire_function, which carries
 * the public anon key, exactly as the three Salesforce jobs do. So this
 * function accepts NO caller-supplied parameters at all: it chooses its own
 * patients from skin_progress_queue and is bounded by its own cap. The worst
 * an outsider who finds the URL can do is make tonight's batch run early.
 *
 * ── Why it stops before it is finished ──
 *
 * Twenty-five patients is up to fifty gateway calls, and a vision call with
 * two clinic photos is not quick. Measured against the real queue, the first
 * 25 patients need 49 calls - several minutes, well past both the platform's
 * invocation limit and sf_fire_function's own 150-second timeout. So this
 * follows the deadline pattern the sf-import-* functions and
 * fix-photo-content-types already use: stop STARTING work at 90 seconds, say
 * so in the reply, and let the next call continue. The queue is what makes
 * that safe - it hands back whatever is still unfinished.
 *
 * One deliberate difference from skin-analysis: no retry loop on a 503. That
 * function tries three times per click, which is right for a clinician waiting
 * at a screen and wrong in a batch, where it triples the bill for nothing.
 * Here a failure writes nothing, so the queue returns the pair next time.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

/** Patients per invocation. A cap, not a cursor: the queue drains itself. */
const PATIENTS_PER_RUN = 25;

/**
 * Stop starting new pairs after this long. The same 90 seconds the other
 * batch functions here use, chosen so the reply still arrives inside
 * sf_fire_function's 150-second timeout.
 */
const RUN_BUDGET_MS = 90_000;

/**
 * Gateway calls in flight at once. These are I/O bound - the work happens at
 * the model - so a small pool turns five minutes into two. Deliberately
 * small: a 429 from the gateway wastes the call, and at three the queue is
 * never more than three pairs ahead of what has been written.
 */
const POOL = 3;

const MODEL = "google/gemini-2.5-flash";

/**
 * The body areas a figure can be filed under.
 *
 * A fixed list, because the free text cannot group: the first ten rows the
 * clinic computed said "crown of the scalp", "superior scalp and crown",
 * "vertex and mid-scalp" and "scalp crown and vertex" for one region. The
 * model's own words are kept alongside in matched_area for the clinician to
 * read; this is the one that puts two figures on the same shelf.
 */
const AREA_KEYS = [
  "scalp", "face", "neck", "chest", "back", "abdomen",
  "arm", "hand", "underarm", "leg", "foot", "other",
] as const;

/** More than this in one comparison is a model losing the plot, not a patient. */
const MAX_AREAS = 4;

const INSTRUCTIONS = `You are a dermatology AI reading a patient's clinical photographs from The Skin Clinic, taken across several visits over months or years.

You are given the photographs from each visit in turn, oldest visit first. Each visit is numbered, and each photograph within it is numbered. The clinic photographs a patient from several angles at each visit - frontal, left, right, scalp, close-ups - and NOTHING in their records says which is which, nor which treatment any of them is for. Working that out from the pictures is your job.

A patient is usually treated for more than one thing over time: a course of facials in one year, a hair treatment the next. Their earliest visit and their latest visit are often about COMPLETELY DIFFERENT body areas, and comparing those two would be meaningless. So you must measure each area across the visits that actually show it.

STEP 1 - WORK OUT WHICH AREAS APPEAR, AND IN WHICH VISITS. Go through the visits and note, for each body area photographed, the visits it appears in.

STEP 2 - FOR EACH AREA SEEN IN TWO OR MORE VISITS, REPORT UP TO TWO COMPARISONS:
- "overall": the EARLIEST visit showing that area against the LATEST visit showing that area. This is the area's whole treatment history, not the patient's.
- "since_last": the two most recent visits showing that area. Leave this out entirely when it would be the same pair as "overall".

JUDGE THE AREA, NOT THE FRAMING. A different zoom, distance, crop, lighting, device or tilt of the SAME area is NOT a reason to reject a pair. A wide shot of the crown of a head and a close-up of the same bald patch ARE a valid pair: find the landmarks that appear in both - a hairline, a whorl, a mole, the edge of an ear - and compare what you can see in both.

STEP 3 - REFUSE ONLY IF NOTHING CAN BE MEASURED. Refuse if no body area appears in two or more visits with views that can be matched, or if the photographs are not clinical skin photographs (documents, prescriptions, reports, screenshots, products, rooms), or are too blurred, dark or obstructed to assess, or do not plausibly show the same person.

If you refuse, respond ONLY with:
{"comparable": false, "reason": "<one short sentence saying what the photographs actually show>"}

Do not score a pair you have refused. An improvement percentage across two different body parts is worse than no answer, because it goes into a patient's record.

STEP 4 - OTHERWISE, respond ONLY with:
{
  "comparable": true,
  "areas": [
    {
      "areaKey": "<exactly one of: ${AREA_KEYS.join(", ")}>",
      "matchedArea": "<the area these photographs show, in three or four words>",
      "measure": "<overall or since_last>",
      "beforeVisit": <visit number of the earlier photograph>,
      "beforePhoto": <photograph number within that visit>,
      "afterVisit": <visit number of the later photograph>,
      "afterPhoto": <photograph number within that visit>,
      "overallImprovement": <number 0-100>,
      "summary": "<2-3 sentence summary of the change in THIS area>",
      "metrics": [{ "name": "<metric>", "before": <0-10>, "after": <0-10>, "change": "<improved/worsened/unchanged>" }],
      "details": "<detailed paragraph on the skin changes observed in this area>"
    }
  ]
}

Report at most ${MAX_AREAS} areas, and for each at most one "overall" and one "since_last".

Every entry MUST carry areaKey, measure, and all four of beforeVisit, beforePhoto, afterVisit, afterPhoto, and beforeVisit must be EARLIER than afterVisit. An entry missing any of those, or with the visits the wrong way round, is discarded - a figure nobody can trace back to two photographs is not a clinical finding, and a backwards pair would report a worsening as an improvement.

Cover at least Texture, Tone Evenness, Pigmentation, Hydration, Pore Visibility and Fine Lines where they apply to the area. Scores run 1 (worst) to 10 (best). overallImprovement is 0 for no improvement and 100 for complete resolution; it must never exceed 100.

Respond with raw JSON only - no markdown, no code fences, no commentary.`;

/**
 * How much of a patient's history goes into one call.
 *
 * The runner used to look at three visits - first, previous, latest - and
 * Kiran Shetty has eighteen. His first visit photographs a face, his latest
 * photographs a scalp, so "first to latest" could only ever refuse, and the
 * fifteen visits in between, including every one where his face appears,
 * were never fetched. 1,355 of the clinic's 2,954 eligible patients have
 * five visits or more.
 *
 * So a slice of the history goes in instead, and the model is asked to
 * measure each area across the visits that actually contain it.
 */
const VISITS_PER_CALL = 5;
const SHOTS_PER_VISIT = 4;

interface Photo { id: string; photo_url: string; taken_at: string }
type Measure = "overall" | "since_last";

/** One visit's worth of photographs, as the model is shown them. */
interface Visit { day: string; photos: Photo[] }

/** One patient's comparison: a slice of their history, in one call. */
interface Job {
  patientId: string;
  latestDay: string;
  visits: Visit[];
}

/** A patient's turn in the queue, as the SQL hands it over. */
interface QueueRow {
  patient_id: string;
  first_day: string | null;
  prev_day: string | null;
  latest_day: string | null;
}

/**
 * Run a list of jobs a few at a time.
 *
 * The same ten-line helper fix-photo-content-types uses; it is written per
 * function in this repo rather than shared, so it is copied rather than
 * imported.
 */
async function mapPool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  });
  await Promise.all(workers);
}

/** Oldest first, and only rows with something to fetch. */
function ordered(photos: Photo[]): Photo[] {
  return [...photos]
    .filter((p) => p?.id && p?.photo_url)
    .sort((a, b) => {
      const d = Date.parse(a.taken_at) - Date.parse(b.taken_at);
      return d !== 0 ? d : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
}

/** The clinic's own day for a photo, which is how visits are grouped. */
function clinicDay(takenAt: string): string {
  return new Date(takenAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/**
 * At most `limit` items, spread evenly across the list.
 *
 * Evenly, not the first few: a visit's photographs run wide shots then
 * close-ups, so taking the head would send four crops of one lesion and drop
 * every frame that makes a matching view findable. The same argument applies
 * to picking visits out of a long history.
 */
function sample<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  if (limit <= 1) return items.slice(0, limit);
  const step = (items.length - 1) / (limit - 1);
  return Array.from({ length: limit }, (_, i) => items[Math.round(i * step)]);
}

/**
 * Which visits to show, out of however many the patient has.
 *
 * The first, the latest and the one before the latest are always in: they
 * are what "total progress" and "since the last visit" are anchored on. The
 * remaining slots are spread across what is left, so a patient with
 * forty-four visits is sampled rather than cut off after three.
 */
/**
 * `limit` items taken from the INSIDE of a list, not from its ends.
 *
 * Different job from sample(), and the difference matters. Within a visit you
 * want the extremes - the wide shot and the close-up both help find a
 * matching view. Across a history you want the opposite: the ends are
 * already spoken for, and taking the endpoints of what is left picks the
 * visits sitting immediately beside them.
 *
 * Kiran Shetty is what that looked like. Eighteen visits, and the two filler
 * slots went to 6 July 2023 - the day after his first visit - and 23
 * September 2026, three weeks before his previous one. Every visit in 2025
 * and most of 2026 went unseen, and his face came back measured across a
 * single day, labelled as his whole history.
 */
function spread<T>(items: T[], limit: number): T[] {
  if (limit <= 0) return [];
  if (items.length <= limit) return items;
  return Array.from({ length: limit }, (_, i) =>
    items[Math.floor(((i + 0.5) * items.length) / limit)]);
}

export function pickVisitDays(days: string[], limit = VISITS_PER_CALL): string[] {
  const all = [...new Set(days)].sort();
  if (all.length <= limit) return all;

  const must = new Set<string>([all[0], all[all.length - 1]]);
  if (limit >= 3) must.add(all[all.length - 2]);

  const rest = all.filter((d) => !must.has(d));
  for (const d of spread(rest, Math.max(0, limit - must.size))) must.add(d);

  return [...must].sort();
}

/** The slice of history that goes to the model, or nothing to ask about. */
function jobFor(row: QueueRow, byDay: Map<string, Photo[]>): Job | null {
  const latest = row.latest_day;
  if (!latest) return null;

  const days = pickVisitDays([...byDay.keys()]);
  const visits = days
    .map((day) => ({ day, photos: sample(ordered(byDay.get(day) ?? []), SHOTS_PER_VISIT) }))
    .filter((v) => v.photos.length > 0);

  // One visit is not a comparison.
  if (visits.length < 2) return null;
  return { patientId: row.patient_id, latestDay: latest, visits };
}

/** One area's score, already checked against the visits it names. */
interface AreaVerdict {
  areaKey: string;
  measure: Measure;
  matchedArea: string | null;
  before: Photo;
  after: Photo;
  beforeDay: string;
  afterDay: string;
  improvement: number;
  metrics: unknown[];
  summary: string | null;
}

interface Verdict {
  comparable: boolean;
  reason: string | null;
  /** Empty whenever comparable is false. */
  areas: AreaVerdict[];
}

const refused = (reason: string): Verdict => ({ comparable: false, reason, areas: [] });

/** A 1-based index the model returned, or null if it is not one. */
function pickIndex(raw: unknown, count: number): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > count) return null;
  return n;
}

/** The fixed key, or "other" - never the model's own word. */
function pickAreaKey(raw: unknown): string {
  const k = String(raw ?? "").trim().toLowerCase();
  return (AREA_KEYS as readonly string[]).includes(k) ? k : "other";
}

/**
 * One entry from the areas array, or null if it cannot be trusted.
 *
 * Null drops that area and leaves the others standing. Four ways a vision
 * model gets this wrong, all seen: no figure at all; a figure off the scale
 * it was asked for; a score with no photographs named; and the visits the
 * wrong way round - which would report a worsening as an improvement, and is
 * the one that would be believed.
 */
function readArea(raw: unknown, visits: Visit[]): AreaVerdict | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;

  const bv = pickIndex(r.beforeVisit, visits.length);
  const av = pickIndex(r.afterVisit, visits.length);
  if (bv === null || av === null || bv >= av) return null;

  const beforeVisit = visits[bv - 1];
  const afterVisit = visits[av - 1];
  const bp = pickIndex(r.beforePhoto, beforeVisit.photos.length);
  const ap = pickIndex(r.afterPhoto, afterVisit.photos.length);
  if (bp === null || ap === null) return null;

  // Number(null) and Number("") are 0 - a finite, real-looking score. An
  // entry that named its photographs and gave no figure must not become 0%.
  const raw0 = r.overallImprovement;
  if (raw0 === null || raw0 === undefined || raw0 === "") return null;
  const value = Number(raw0);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;

  const measure: Measure = String(r.measure ?? "").trim() === "since_last" ? "since_last" : "overall";

  return {
    areaKey: pickAreaKey(r.areaKey),
    measure,
    matchedArea: typeof r.matchedArea === "string" && r.matchedArea.trim() ? r.matchedArea.trim() : null,
    before: beforeVisit.photos[bp - 1],
    after: afterVisit.photos[ap - 1],
    beforeDay: beforeVisit.day,
    afterDay: afterVisit.day,
    improvement: Math.round(value * 10) / 10,
    metrics: Array.isArray(r.metrics) ? r.metrics : [],
    summary: typeof r.summary === "string" ? r.summary : null,
  };
}

/**
 * What the model said, taken only as far as it can be trusted.
 *
 * A reply is refused when it says nothing can be measured, when it vouches
 * and sends nothing usable, or when every area it returned failed its own
 * check - silence is not consent in any of the three.
 */
function readVerdict(raw: unknown, visits: Visit[]): Verdict {
  if (!raw || typeof raw !== "object") return refused("The AI sent nothing readable back.");
  const r = raw as Record<string, unknown>;

  if (r.comparable === false) {
    const why = typeof r.reason === "string" && r.reason.trim() ? r.reason.trim() : "The two photos do not show the same area.";
    return refused(why);
  }
  if (r.comparable !== true) return refused("The AI did not confirm the photos show the same area.");

  const entries = Array.isArray(r.areas) ? r.areas : [];
  if (!entries.length) return refused("The AI vouched for the photos but named no area it had compared.");

  // One row per (area, measure): the table's own key, so a duplicate would
  // overwrite its twin and the clinic would see one of them at random.
  const seen = new Set<string>();
  const areas: AreaVerdict[] = [];
  for (const entry of entries) {
    const area = readArea(entry, visits);
    if (!area) continue;
    const key = `${area.areaKey}|${area.measure}`;
    if (seen.has(key)) continue;
    seen.add(key);
    areas.push(area);
    if (seen.size >= MAX_AREAS * 2) break;
  }
  if (!areas.length) return refused("The AI gave no area with a usable improvement figure.");

  return { comparable: true, reason: null, areas };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const deadline = Date.now() + RUN_BUDGET_MS;

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("LOVABLE_API_KEY");
  if (!url || !serviceKey) return json({ error: "Supabase is not configured" }, 500);
  if (!apiKey) return json({ error: "Lovable AI is not configured" }, 401);

  const admin = createClient(url, serviceKey);

  // The brake, checked before any work is chosen as well as before every call.
  const { data: latched } = await admin
    .from("skin_ai_state").select("reason,status_code").eq("id", "skin").maybeSingle();
  if (latched) return json({ error: latched.reason, latched: true }, latched.status_code ?? 402);

  // Scope comes from the path, never from a body: ?today=1 is what the nightly
  // job calls, and it only narrows the work. Nothing a caller sends can widen
  // the batch, name a patient, or raise the cap.
  const onlyToday = new URL(req.url).searchParams.get("today") === "1";

  const { data: queue, error: queueError } = await admin
    .rpc("skin_progress_queue", { p_limit: PATIENTS_PER_RUN, p_only_today: onlyToday });
  if (queueError) return json({ error: queueError.message }, 500);

  const rows = (queue ?? []) as QueueRow[];
  const patientIds = rows.map((q) => q.patient_id);

  const report = {
    patients: patientIds.length,
    pairs_due: 0,
    scored: 0,
    refused: 0,
    failed: 0,
    stopped_early: false,
    not_started: 0,
    latched: false,
    no_pairs_built: 0,
    areas: [] as string[],
    reasons: [] as { patient_id: string; reason: string }[],
  };
  if (patientIds.length === 0) return json(report);

  /**
   * Photographs, fetched ONE PATIENT AT A TIME.
   *
   * This was a single `.in(patient_id, ...)` query and it was quietly broken.
   * PostgREST returns at most 1,000 rows by default; 25 queued patients hold
   * 1,138 photographs between them, and the query was ordered by date across
   * the whole set - so the thousand that came back were the OLDEST, and
   * patients whose photographs are recent got none of their latest visit at
   * all. They were queued, yielded no comparison, and silently stayed queued.
   * The run that exposed it reported 25 patients and 4 pairs due.
   *
   * It also means the previous design's "latest photo" was frequently not the
   * patient's latest, which is part of why the first automatic run scored 1
   * in 19.
   *
   * Per patient, the busiest record in this clinic holds 261 photographs, so
   * a single patient cannot reach the cap on their own.
   */
  const byPatientDay = new Map<string, Map<string, Photo[]>>();
  await mapPool(patientIds, 6, async (patientId) => {
    const { data, error } = await admin
      .from("patient_photos").select("id,photo_url,taken_at")
      .eq("patient_id", patientId)
      .order("taken_at", { ascending: true });
    if (error) {
      console.error("skin-progress-run photos", patientId, error.message);
      return;
    }
    const days = new Map<string, Photo[]>();
    for (const row of (data ?? []) as Photo[]) {
      const day = clinicDay(row.taken_at);
      days.set(day, [...(days.get(day) ?? []), row]);
    }
    byPatientDay.set(patientId, days);
  });

  const jobs: Job[] = [];
  for (const row of rows) {
    const job = jobFor(row, byPatientDay.get(row.patient_id) ?? new Map());
    // A patient the queue handed over who yields nothing is a fault, not a
    // quiet no-op: it is what the 1,000-row truncation looked like from
    // outside, and it looked like nothing at all.
    if (!job) { report.no_pairs_built += 1; continue; }
    jobs.push(job);
  }
  report.pairs_due = jobs.length;

  let stop: string | null = null;

  await mapPool(jobs, POOL, async (job) => {
    const { patientId, latestDay, visits } = job;
    if (stop) { report.not_started += 1; return; }
    // Out of time. A pair already in flight is always finished and written -
    // abandoning one mid-call would spend the money and keep nothing.
    if (Date.now() > deadline) {
      report.stopped_early = true;
      report.not_started += 1;
      return;
    }

    // Re-read the latch between calls: a backfill is thousands of requests and
    // the credits can run out in the middle of one.
    const { data: tripped } = await admin
      .from("skin_ai_state").select("status_code").eq("id", "skin").maybeSingle();
    if (tripped) { stop = "AI latch tripped mid-run"; report.latched = true; report.not_started += 1; return; }

    let verdict: Verdict;
    try {
      const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: "system", content: INSTRUCTIONS },
            {
              role: "user",
              // Every visit and every image inside it is numbered in the text
              // before it, so the reply can be tied back to real photo ids and
              // real dates rather than to the order things happened to arrive.
              content: [
                { type: "text", text: `${visits.length} visits, oldest first.` },
                ...visits.flatMap((visit, v) => ([
                  { type: "text", text: `VISIT ${v + 1} (${visit.day}) - ${visit.photos.length} photograph(s):` },
                  ...visit.photos.flatMap((photo, i) => ([
                    { type: "text", text: `Visit ${v + 1}, photo ${i + 1}:` },
                    { type: "image_url", image_url: { url: photo.photo_url } },
                  ])),
                ])),
                { type: "text", text: "Work out which areas appear in which visits, then measure each area across the visits that show it." },
              ],
            },
          ],
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        // Out of credits or not allowed: trip the latch so the rest of the
        // backfill stops instead of burning through thousands of failures.
        if (response.status === 402 || response.status === 403) {
          await admin.from("skin_ai_state").upsert({
            id: "skin", reason: text.slice(0, 500) || "The AI gateway refused the request",
            status_code: response.status, updated_at: new Date().toISOString(),
          });
          stop = `Gateway returned ${response.status}`;
          report.latched = true;
          return;
        }
        // Anything else (429, 503, a timeout) is left for the next run: the
        // pair stays in the queue because nothing was written for it.
        report.failed += 1;
        return;
      }

      const payload = await response.json();
      let content = String(payload.choices?.[0]?.message?.content ?? "").trim();
      if (content.startsWith("```")) {
        content = content.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
      }
      verdict = readVerdict(JSON.parse(content), visits);
    } catch (error) {
      // A reply that is not JSON, or a network failure. Counted, not stored:
      // a parse failure is not a clinical finding.
      console.error("skin-progress-run", patientId, error);
      report.failed += 1;
      return;
    }

    const now = new Date().toISOString();
    const common = {
      patient_id: patientId,
      model: MODEL,
      computed_at: now,
      // Not after_day: an area's figure now ends at the last visit showing
      // THAT area, so after_day can no longer answer "is this patient up to
      // date with their latest visit". This can.
      computed_for_day: latestDay,
    };

    // A refusal is about the whole slice of history, so it is one row under
    // 'other' with no photographs named: pointing it at two arbitrary
    // pictures would say the model looked at those and said no.
    const rows = verdict.comparable
      ? verdict.areas.map((area) => ({
          ...common,
          measure: area.measure,
          area_key: area.areaKey,
          matched_area: area.matchedArea,
          before_day: area.beforeDay,
          after_day: area.afterDay,
          before_photo_id: area.before.id,
          after_photo_id: area.after.id,
          before_taken_at: area.before.taken_at,
          after_taken_at: area.after.taken_at,
          improvement: area.improvement,
          comparable: true,
          not_comparable_reason: null,
          summary: area.summary,
          metrics: area.metrics,
        }))
      : [{
          ...common,
          measure: "overall",
          area_key: "other",
          matched_area: null,
          before_day: visits[0]?.day ?? null,
          after_day: latestDay,
          before_photo_id: null,
          after_photo_id: null,
          before_taken_at: null,
          after_taken_at: null,
          improvement: null,
          comparable: false,
          not_comparable_reason: verdict.reason,
          summary: null,
          metrics: [],
        }];

    const { error: writeError } = await admin
      .from("skin_progress")
      .upsert(rows, { onConflict: "patient_id,measure,area_key" });

    if (writeError) {
      console.error("skin-progress-run write", patientId, writeError.message);
      report.failed += 1;
      return;
    }

    if (verdict.comparable) {
      report.scored += verdict.areas.length;
      for (const a of verdict.areas) report.areas.push(a.areaKey);
    } else {
      report.refused += 1;
      report.reasons.push({ patient_id: patientId, reason: verdict.reason ?? "" });
    }
  });

  return json(stop ? { ...report, stopped: stop } : report);
});
