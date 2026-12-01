/**
 * The Skin Tracker's number, kept.
 *
 * The AI already returns an improvement out of 100. Until now a clinician
 * picked the two photos by hand and the answer lived inside an
 * ai_repository JSON blob, where nothing could list it or report on it.
 *
 * ── Why a pair has to be vouched for ──
 *
 * Picking the photos automatically has nothing to go on. photo_type is
 * 'before' on all 91,522 of them, 94% have no appointment, and a patient
 * averages fifteen photos - a face, a scalp, a back, an arm. "First" and
 * "latest" will often be different parts of a person, and an improvement
 * percentage computed across those is not a weak number, it is a made-up one
 * in a medical record.
 *
 * So the model is asked first whether the two photos show the same area and
 * view, and a pair it will not vouch for is stored as not comparable with no
 * score at all. Everything here exists to keep that promise: a score that
 * arrives without the vouch, or outside 0-100, is dropped rather than shown.
 */

export type SkinMeasure = "overall" | "since_last";

export interface PhotoForPairing {
  id: string;
  photo_url: string;
  /** When the photo was taken; the clinic's own ordering, not created_at. */
  taken_at: string | null;
}

export interface SkinPair {
  measure: SkinMeasure;
  before: PhotoForPairing;
  after: PhotoForPairing;
}

/** Oldest first. A photo with no date sorts last rather than pretending to be first. */
export function orderedPhotos(photos: PhotoForPairing[]): PhotoForPairing[] {
  return [...photos]
    .filter((p) => p?.id && p?.photo_url)
    .sort((a, b) => {
      const at = a.taken_at ? Date.parse(a.taken_at) : Number.POSITIVE_INFINITY;
      const bt = b.taken_at ? Date.parse(b.taken_at) : Number.POSITIVE_INFINITY;
      if (Number.isNaN(at) || Number.isNaN(bt)) return 0;
      return at - bt;
    });
}

/**
 * The two comparisons the clinic asked for.
 *
 * "overall" is the first photo against the latest. "since_last" is the one
 * before the latest against the latest - the change since the previous time.
 * With exactly two photos those are the same comparison, so only the overall
 * one is made: running the AI twice on one pair would be paying twice for an
 * identical answer.
 */
export function skinPairs(photos: PhotoForPairing[]): SkinPair[] {
  const ordered = orderedPhotos(photos);
  if (ordered.length < 2) return [];

  const first = ordered[0];
  const latest = ordered[ordered.length - 1];
  const previous = ordered[ordered.length - 2];

  const pairs: SkinPair[] = [{ measure: "overall", before: first, after: latest }];
  if (previous.id !== first.id) {
    pairs.push({ measure: "since_last", before: previous, after: latest });
  }
  return pairs;
}

/**
 * Why a reply was refused, which is not the same question as whether it was.
 *
 * "pair"    - the model looked and said no. The photos really are the problem.
 * "service" - the analysis service is out of date and never answered the
 *             question. The photos are fine and the clinic can do nothing
 *             about it; telling them to pick better ones is wrong advice.
 * "reply"   - the service answered, but with something unusable.
 */
export type SkinRefusal = "pair" | "service" | "reply";

export interface SkinVerdict {
  comparable: boolean;
  improvement: number | null;
  reason: string | null;
  /** Null when the pair was accepted. */
  kind: SkinRefusal | null;
  metrics: unknown[];
  summary: string | null;
}

const REFUSED = (reason: string, kind: SkinRefusal = "reply"): SkinVerdict => ({
  comparable: false, improvement: null, reason, kind, metrics: [], summary: null,
});

/**
 * The shape the ungated function returns: a finished analysis with no verdict
 * attached, because that version was never asked for one.
 *
 * Worth telling apart from a malformed reply. Between 27 November and the
 * deploy that followed, this was EVERY reply - the client had begun requiring
 * a vouch the deployed function did not send - and the clinic was told for
 * four days that there was something wrong with their photographs.
 */
function looksLikeUngatedAnalysis(r: Record<string, unknown>): boolean {
  if ("comparable" in r) return false;
  if (r.overallImprovement === undefined || r.overallImprovement === null) return false;
  return Array.isArray(r.metrics) || typeof r.summary === "string";
}

/**
 * What the model said, taken only as far as it can be trusted.
 *
 * Three ways a reply is refused, and each has been seen from a vision model:
 * it says the photos are not comparable (what the gate is for); it says they
 * are but gives no usable number; or it gives a number outside the scale it
 * was asked for. The dialog today renders whatever arrives, unclamped - a
 * "160% improvement" would print.
 */
export function readVerdict(raw: unknown): SkinVerdict {
  if (!raw || typeof raw !== "object") return REFUSED("The AI sent nothing readable back.");
  const r = raw as Record<string, unknown>;

  if (r.comparable === false) {
    const why = typeof r.reason === "string" && r.reason.trim()
      ? r.reason.trim()
      : "The two photos do not show the same area.";
    return REFUSED(why, "pair");
  }
  if (looksLikeUngatedAnalysis(r)) {
    // Still refused - an unvouched score is exactly what the gate is for -
    // but the fault is the service's, and saying so is the difference between
    // somebody redeploying it and somebody re-photographing a patient.
    return REFUSED(
      "The photo comparison service is out of date: it answered without saying whether the two photos can be compared.",
      "service",
    );
  }
  if (r.comparable !== true) {
    // No vouch, no score. Silence is not consent here.
    return REFUSED("The AI did not confirm the photos show the same area.");
  }

  // Number(null) and Number("") are 0, which is a real score and a finite
  // one - so a reply that vouched for the pair and gave no figure would be
  // stored as "0% improvement". Rejected before the conversion.
  const raw0 = r.overallImprovement;
  if (raw0 === null || raw0 === undefined || raw0 === "") return REFUSED("The AI gave no improvement figure.");
  const value = Number(raw0);
  if (!Number.isFinite(value)) return REFUSED("The AI gave no improvement figure.");
  if (value < 0 || value > 100) return REFUSED(`The AI gave an improvement of ${value}, which is outside 0-100.`);

  return {
    comparable: true,
    improvement: Math.round(value * 10) / 10,
    reason: null,
    kind: null,
    metrics: Array.isArray(r.metrics) ? r.metrics : [],
    summary: typeof r.summary === "string" ? r.summary : null,
  };
}

/**
 * The clinic's own day for a photograph, which is what a "visit" is here.
 *
 * Mirrors clinicDay in supabase/functions/skin-progress-run/index.ts, which
 * in turn has to agree with the queue's
 * `(taken_at at time zone 'Asia/Kolkata')::date`. If these three ever
 * disagree the card promises a measurement the queue does not think is due -
 * or stays silent about one that is.
 */
export function clinicDay(takenAt: string): string {
  return new Date(takenAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/**
 * How many separate visits a patient has photographs from.
 *
 * Two or more is the whole of eligibility: one visit has nothing to compare
 * against, and 3,015 of the 5,969 patients with photographs are in exactly
 * that position. Counting photographs instead would say a patient
 * photographed five times in one afternoon can be measured, and they cannot.
 */
export function photoDayCount(photos: { taken_at?: string | null }[] | null | undefined): number {
  const days = new Set<string>();
  for (const photo of photos ?? []) {
    const taken = photo?.taken_at;
    if (!taken) continue;
    const day = clinicDay(taken);
    if (day && day !== "Invalid Date") days.add(day);
  }
  return days.size;
}

/**
 * Whether the overnight run will reach this patient on its next pass.
 *
 * The nightly job is scoped to patients photographed THAT day, so "measured
 * overnight" is true for somebody seen this morning and quite wrong for
 * somebody last seen in March - they wait until their next visit. The card
 * said the former to everybody, which is how the clinic came to expect a
 * figure the following morning for a patient whose last visit was months
 * ago.
 */
export function dueOvernight(
  photos: { taken_at?: string | null }[] | null | undefined,
  now: Date = new Date(),
): boolean {
  const today = clinicDay(now.toISOString());
  for (const photo of photos ?? []) {
    if (photo?.taken_at && clinicDay(photo.taken_at) === today) return true;
  }
  return false;
}

export interface SkinProgressRow {
  measure: string;
  improvement: number | string | null;
  comparable: boolean;
  not_comparable_reason: string | null;
  computed_at: string | null;
  /** The fixed body-area key a figure is filed under. */
  area_key?: string | null;
  /** The AI's own words for what the two photographs showed. */
  matched_area?: string | null;
  before_day?: string | null;
  after_day?: string | null;
}

/**
 * What a body-area key is called on screen.
 *
 * A patient under treatment for two things at once gets a figure for each,
 * and the key is what puts them on separate shelves - the AI's own wording
 * cannot, because "crown of the scalp", "superior scalp and crown" and
 * "vertex and mid-scalp" are three names for one region.
 */
const AREA_LABELS: Record<string, string> = {
  scalp: "Scalp", face: "Face", neck: "Neck", chest: "Chest", back: "Back",
  abdomen: "Abdomen", arm: "Arm", hand: "Hand", underarm: "Underarm",
  leg: "Leg", foot: "Foot", other: "Other areas",
};

export function areaLabel(key: string | null | undefined): string {
  const k = String(key ?? "").trim().toLowerCase();
  return AREA_LABELS[k] ?? AREA_LABELS.other;
}

/** Areas in the order a clinician reads them; anything unlisted sorts last. */
export const AREA_ORDER = [
  "face", "scalp", "neck", "underarm", "chest", "back",
  "abdomen", "arm", "hand", "leg", "foot", "other",
];

export function areaRank(key: string | null | undefined): number {
  const i = AREA_ORDER.indexOf(String(key ?? "other").trim().toLowerCase());
  return i === -1 ? AREA_ORDER.length : i;
}

/** The line on the patient's record. A missing number reads as missing. */
export function progressLabel(row: SkinProgressRow | null | undefined): string {
  if (!row) return "Not measured yet";
  if (!row.comparable) return row.not_comparable_reason || "Not comparable";
  // Not `Number(row.improvement)` alone: Number(null) and Number("") are both
  // 0, so a row with no figure would have printed "0% improvement" - which is
  // the one thing this whole feature must never say about photos nobody
  // measured.
  if (row.improvement === null || row.improvement === undefined || row.improvement === "") {
    return "Not measured yet";
  }
  const n = Number(row.improvement);
  if (!Number.isFinite(n)) return "Not measured yet";
  return `${n}% improvement`;
}

export const measureLabel = (measure: string): string =>
  measure === "since_last" ? "Since the previous photo" : "First photo to latest";
