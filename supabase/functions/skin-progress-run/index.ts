import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

/**
 * The Skin Tracker, run without a clinician clicking.
 *
 * It picks its own work, compares two photos per measure through the Lovable
 * gateway, and writes the improvement % into skin_progress - first photo to
 * latest, and previous photo to latest.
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

const INSTRUCTIONS = `You are a dermatology AI comparing clinical photographs of ONE patient from The Skin Clinic, taken at two different visits.

You are given every photograph from an EARLIER visit, then every photograph from a LATER visit. The clinic photographs a patient from several angles at each visit - frontal, left, right, scalp, close-ups - and NOTHING in their records says which is which. Finding the pair that matches is your first job, and it is the job that makes the rest worth doing.

STEP 1 - CHOOSE THE PAIR. Pick ONE photograph from the earlier visit and ONE from the later visit that show the SAME body area from a view close enough to compare. Prefer the pair that shows the condition being treated most clearly. Photographs are numbered in the text before each image; use those numbers.

JUDGE THE AREA, NOT THE FRAMING. A different zoom, distance, crop, lighting, device or tilt of the SAME area is NOT a reason to reject a pair. A wide shot of the crown of a head and a close-up of the same bald patch ARE a valid pair: find the landmarks that appear in both - a hairline, a whorl, a mole, the edge of an ear - and compare what you can see in both.

STEP 2 - REFUSE IF THERE IS NO SUCH PAIR. Refuse if ANY of these is true of every candidate pair:
- no area photographed at the earlier visit was photographed again at the later one (a face visit and a back visit)
- the only shared region appears from views with no landmark in common to match (a front view against a strict profile)
- the photographs are not clinical skin photographs (documents, prescriptions, reports, screenshots, products, rooms)
- they are too blurred, too dark or too obstructed to assess
- they do not plausibly show the same person

If you refuse, respond ONLY with:
{"comparable": false, "reason": "<one short sentence saying what the two sets of photographs actually show>"}

Do not score a pair you have refused. An improvement percentage across two different body parts is worse than no answer, because it goes into a patient's record.

STEP 3 - ONLY IF you found a matching pair, score THAT pair and respond ONLY with:
{
  "comparable": true,
  "beforeIndex": <the number of the earlier photo you chose>,
  "afterIndex": <the number of the later photo you chose>,
  "matchedArea": "<the area both photos show, in three or four words>",
  "overallImprovement": <number 0-100>,
  "summary": "<2-3 sentence summary of the change>",
  "metrics": [{ "name": "<metric>", "before": <0-10>, "after": <0-10>, "change": "<improved/worsened/unchanged>" }],
  "details": "<detailed paragraph on the skin changes observed>"
}

beforeIndex and afterIndex are REQUIRED when comparable is true. Without them the score cannot be recorded against the photographs it came from, and it will be discarded.

Cover at least Texture, Tone Evenness, Pigmentation, Hydration, Pore Visibility and Fine Lines. Scores run 1 (worst) to 10 (best). overallImprovement is 0 for no improvement and 100 for complete resolution; it must never exceed 100.

Respond with raw JSON only - no markdown, no code fences, no commentary.`;

/**
 * Photographs sent from each visit.
 *
 * A visit averages five or six shots and the busiest in the queue has twenty.
 * Twenty plus twenty in one request is slow and dear for no gain, so each
 * side is sampled evenly across the day rather than truncated - truncation
 * would send six close-ups of one lesion and omit the wide shots that make a
 * pair findable.
 */
const SHOTS_PER_VISIT = 6;

interface Photo { id: string; photo_url: string; taken_at: string }
type Measure = "overall" | "since_last";

/** One comparison: every photo of the earlier visit against the later one. */
interface Job {
  patientId: string;
  measure: Measure;
  beforeDay: string;
  afterDay: string;
  before: Photo[];
  after: Photo[];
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
 * At most SHOTS_PER_VISIT, spread evenly across the visit.
 *
 * Evenly, not the first six: a visit's photographs run wide shots then
 * close-ups, so taking the head of the list would send six crops of one
 * lesion and drop every frame that makes a matching view findable.
 */
function sample(photos: Photo[], limit = SHOTS_PER_VISIT): Photo[] {
  if (photos.length <= limit) return photos;
  const step = (photos.length - 1) / (limit - 1);
  return Array.from({ length: limit }, (_, i) => photos[Math.round(i * step)]);
}

/**
 * The two comparisons the clinic asked for, as VISITS rather than photos.
 *
 * "overall" is the first visit against the latest; "since_last" the visit
 * before the latest against the latest. Where those are the same visit only
 * 'overall' is made - running the model twice over one pair would pay twice
 * for an identical answer.
 */
function jobsFor(row: QueueRow, byDay: Map<string, Photo[]>): Job[] {
  const { patient_id: patientId, first_day: first, prev_day: prev, latest_day: latest } = row;
  if (!first || !latest || first === latest) return [];

  const out: Job[] = [];
  const build = (measure: Measure, beforeDay: string): void => {
    const before = sample(ordered(byDay.get(beforeDay) ?? []));
    const after = sample(ordered(byDay.get(latest) ?? []));
    if (!before.length || !after.length) return;
    out.push({ patientId, measure, beforeDay, afterDay: latest, before, after });
  };

  build("overall", first);
  if (prev && prev !== first && prev !== latest) build("since_last", prev);
  return out;
}

interface Verdict {
  comparable: boolean;
  improvement: number | null;
  reason: string | null;
  metrics: unknown[];
  summary: string | null;
  /** 1-based, as the prompt numbers them. Null when the pair was refused. */
  beforeIndex: number | null;
  afterIndex: number | null;
  matchedArea: string | null;
}

const refused = (reason: string): Verdict => ({
  comparable: false, improvement: null, reason, metrics: [], summary: null,
  beforeIndex: null, afterIndex: null, matchedArea: null,
});

/** A 1-based index the model returned, or null if it is not one. */
function pickIndex(raw: unknown, count: number): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > count) return null;
  return n;
}

/**
 * What the model said, taken only as far as it can be trusted.
 *
 * Mirrors src/lib/skinProgress.ts, which the unit tests pin. Three ways a
 * reply is refused, and a vision model produces all three: it says the photos
 * are not comparable (the point of the gate); it vouches for them but gives no
 * usable number; or it gives a number off the scale it was asked for. The
 * existing dialog renders whatever arrives, unclamped - "160% improvement"
 * would print today.
 */
function readVerdict(raw: unknown, beforeCount: number, afterCount: number): Verdict {
  if (!raw || typeof raw !== "object") return refused("The AI sent nothing readable back.");
  const r = raw as Record<string, unknown>;
  if (r.comparable === false) {
    const why = typeof r.reason === "string" && r.reason.trim() ? r.reason.trim() : "The two photos do not show the same area.";
    return refused(why);
  }
  // No vouch, no score. Silence is not consent here.
  if (r.comparable !== true) return refused("The AI did not confirm the photos show the same area.");
  // Number(null) and Number("") are 0 - a finite, real-looking score. A reply
  // that vouched for the pair and gave no figure must not become "0%".
  const raw0 = r.overallImprovement;
  if (raw0 === null || raw0 === undefined || raw0 === "") return refused("The AI gave no improvement figure.");
  const value = Number(raw0);
  if (!Number.isFinite(value)) return refused("The AI gave no improvement figure.");
  if (value < 0 || value > 100) return refused(`The AI gave an improvement of ${value}, which is outside 0-100.`);

  // Which two photographs it scored. Without both, the figure cannot be
  // attached to the pictures it came from, and an improvement percentage
  // nobody can trace back to two photographs is not a clinical finding -
  // it is a number. So this is a refusal, not a guess at index 1.
  const beforeIndex = pickIndex(r.beforeIndex, beforeCount);
  const afterIndex = pickIndex(r.afterIndex, afterCount);
  if (beforeIndex === null || afterIndex === null) {
    return refused("The AI scored a pair without saying which two photographs it compared.");
  }

  return {
    comparable: true,
    improvement: Math.round(value * 10) / 10,
    reason: null,
    metrics: Array.isArray(r.metrics) ? r.metrics : [],
    summary: typeof r.summary === "string" ? r.summary : null,
    beforeIndex,
    afterIndex,
    matchedArea: typeof r.matchedArea === "string" && r.matchedArea.trim() ? r.matchedArea.trim() : null,
  };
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
    pairs_already_done: 0,
    scored: 0,
    refused: 0,
    failed: 0,
    stopped_early: false,
    not_started: 0,
    latched: false,
    reasons: [] as { patient_id: string; measure: string; reason: string }[],
  };
  if (patientIds.length === 0) return json(report);

  // Two queries rather than two per patient.
  const [{ data: photoRows }, { data: existingRows }] = await Promise.all([
    admin.from("patient_photos").select("id,photo_url,taken_at,patient_id")
      .in("patient_id", patientIds).order("taken_at", { ascending: true }),
    admin.from("skin_progress").select("patient_id,measure,before_day,after_day")
      .in("patient_id", patientIds),
  ]);

  // Photographs grouped by patient and then by the clinic's own day, which is
  // what a visit is here: 94% of these rows have no appointment attached, so
  // the date is the only thing that groups them.
  const byPatientDay = new Map<string, Map<string, Photo[]>>();
  for (const row of (photoRows ?? []) as (Photo & { patient_id: string })[]) {
    const days = byPatientDay.get(row.patient_id) ?? new Map<string, Photo[]>();
    const day = clinicDay(row.taken_at);
    const list = days.get(day) ?? [];
    list.push({ id: row.id, photo_url: row.photo_url, taken_at: row.taken_at });
    days.set(day, list);
    byPatientDay.set(row.patient_id, days);
  }

  // What has already been answered, keyed by the two VISITS it was about.
  // It cannot be keyed by photo id any more: which photographs get compared
  // is now the model's answer rather than the query's, so the same pair of
  // visits would look unanswered next run and be paid for twice.
  const answered = new Set(
    ((existingRows ?? []) as { patient_id: string; measure: string; before_day: string | null; after_day: string | null }[])
      .map((r) => `${r.patient_id}|${r.measure}|${r.before_day}|${r.after_day}`),
  );

  const jobs: Job[] = [];
  for (const row of rows) {
    for (const job of jobsFor(row, byPatientDay.get(row.patient_id) ?? new Map())) {
      if (answered.has(`${job.patientId}|${job.measure}|${job.beforeDay}|${job.afterDay}`)) {
        report.pairs_already_done += 1;
        continue;
      }
      jobs.push(job);
    }
  }
  report.pairs_due = jobs.length;

  let stop: string | null = null;

  await mapPool(jobs, POOL, async (job) => {
    const { patientId, measure, beforeDay, afterDay, before, after } = job;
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
              // Every image is preceded by its own number, so the model can
              // name the two it chose and the reply can be tied back to real
              // photo ids rather than to the order they happened to arrive in.
              content: [
                { type: "text", text: `EARLIER VISIT (${beforeDay}) - ${before.length} photograph(s):` },
                ...before.flatMap((photo, i) => ([
                  { type: "text", text: `Earlier photo ${i + 1}:` },
                  { type: "image_url", image_url: { url: photo.photo_url } },
                ])),
                { type: "text", text: `LATER VISIT (${afterDay}) - ${after.length} photograph(s):` },
                ...after.flatMap((photo, i) => ([
                  { type: "text", text: `Later photo ${i + 1}:` },
                  { type: "image_url", image_url: { url: photo.photo_url } },
                ])),
                { type: "text", text: "Choose the matching pair first. If no pair matches, refuse." },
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
      verdict = readVerdict(JSON.parse(content), before.length, after.length);
    } catch (error) {
      // A reply that is not JSON, or a network failure. Counted, not stored:
      // a parse failure is not a clinical finding.
      console.error("skin-progress-run", patientId, measure, error);
      report.failed += 1;
      return;
    }

    // The photographs the model actually chose, or none at all when it
    // refused: a refusal is about the two VISITS, and naming two arbitrary
    // photographs on it would say the model looked at those and said no.
    const chosenBefore = verdict.beforeIndex ? before[verdict.beforeIndex - 1] : null;
    const chosenAfter = verdict.afterIndex ? after[verdict.afterIndex - 1] : null;

    const { error: writeError } = await admin.from("skin_progress").upsert({
      patient_id: patientId,
      measure,
      before_day: beforeDay,
      after_day: afterDay,
      before_photo_id: chosenBefore?.id ?? null,
      after_photo_id: chosenAfter?.id ?? null,
      before_taken_at: chosenBefore?.taken_at ?? null,
      after_taken_at: chosenAfter?.taken_at ?? null,
      improvement: verdict.improvement,
      comparable: verdict.comparable,
      not_comparable_reason: verdict.reason,
      matched_area: verdict.matchedArea,
      summary: verdict.summary,
      metrics: verdict.metrics,
      model: MODEL,
      computed_at: new Date().toISOString(),
    }, { onConflict: "patient_id,measure" });

    if (writeError) {
      console.error("skin-progress-run write", patientId, measure, writeError.message);
      report.failed += 1;
      return;
    }

    if (verdict.comparable) report.scored += 1;
    else {
      report.refused += 1;
      report.reasons.push({ patient_id: patientId, measure, reason: verdict.reason ?? "" });
    }
  });

  return json(stop ? { ...report, stopped: stop } : report);
});
