import { rollUpServiceUsage, type ServiceUsageRow } from "@/lib/serviceUsage";

/**
 * What a service's own record can honestly say about its patients.
 *
 * The Patient Recommendation panel answers three questions - how many people
 * have had this, how they rated it, and how much they improved - and two of
 * them come with a caveat the screen has to carry.
 *
 * ── The improvement figure is a correlation, not a claim ──
 *
 * No photograph in this clinic is linked to a treatment. Of 91,816 photos not
 * one carries a procedure id and only 6% carry an appointment, which is why
 * the Skin Tracker measures BODY AREAS and not services. So "improvement for
 * this service" cannot be computed, and anything calling itself that would be
 * invented.
 *
 * What is real: the improvement of the patients who have had this service.
 * They had other treatments too, and some of the change belongs to those. The
 * figure is therefore labelled by who it covers rather than by what caused it,
 * and `measuredPatients` is reported beside it so a number resting on three
 * people cannot pass for one resting on ninety.
 *
 * ── The rating is withheld rather than softened ──
 *
 * Only 20% of feedback can be linked to a service at all, leaving 56 services
 * with any rating and just 13 with ten or more. An average over two responses
 * is noise. Rather than show it small or grey, it is withheld, and the reason
 * is returned so the panel can say which of the two rules hid it.
 */

/** One body-area figure for one patient, as skin_progress stores it. */
export interface PatientProgressRow {
  patient_id: string | null;
  improvement: number | string | null;
  comparable?: boolean | null;
  area_key?: string | null;
  matched_area?: string | null;
  /** The two photographs this figure was actually measured from. */
  before_photo_id?: string | null;
  after_photo_id?: string | null;
}

/** A patient worth showing, with the little that can be said about them. */
export interface TopPatient {
  patientId: string;
  patientName: string;
  /** Visits at which THIS service was given. */
  visits: number;
  firstVisit: string | null;
  lastVisit: string | null;
  /** Their own rating of a visit, 1-5. */
  rating: number | null;
  /** Their best measured area, 0-100, or null when never measured. */
  improvement: number | null;
  /** Which area that figure is about. Never a service - see the note above. */
  area: string | null;
  /**
   * The area as the Skin Tracker classified it ('face', 'hand', ...), which is
   * what decides whether a photograph may be shown - see photoDisclosure.ts.
   * Distinct from `area`, which is the model's prose for a clinician to read.
   */
  areaKey: string | null;
  /**
   * The photographs the figure was measured FROM, not the patient's latest of
   * anything. The panel used to show whichever photo was most recent, which is
   * how a face card ended up beside a percentage for a hand.
   */
  beforePhotoId: string | null;
  afterPhotoId: string | null;
}

export type RatingWithheld = "too_few" | "below_threshold";

export interface ServiceRecommendation {
  patients: number;
  visits: number;
  /** null whenever `ratingWithheld` is set. */
  avgRating: number | null;
  ratedCount: number;
  ratingWithheld: RatingWithheld | null;
  /** Mean of each measured patient's best area, or null when none are. */
  avgImprovement: number | null;
  /** How many patients that rests on. Shown beside it, always. */
  measuredPatients: number;
  topPatients: TopPatient[];
}

export interface RecommendationSettings {
  /** Fewest ratings before an average is shown at all. */
  minResponses: number;
  /** Only show the average at or above this. 0 shows everything. */
  minRating: number;
  /**
   * Patients to leave out of the top-five list.
   *
   * Used for the patients who have a published testimonial on the same screen.
   * Their name appears in full beside their own words - which is the one thing
   * they consented to - and an anonymised card for the same person directly
   * above it hands a reader the key: "Ha****, left cheek, 92%" sitting over
   * "Harshitha Shetty" is not anonymised at all. So the testimonial speaks for
   * them and the masked card is dropped.
   */
  excludePatientIds?: Iterable<string>;
}

/** How many patients the panel shows. */
export const TOP_PATIENT_COUNT = 5;

const numberOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * Each patient's BEST measured area.
 *
 * Best, not average: a patient treated for scalp hair and facial pigmentation
 * has a figure for each, and averaging them answers neither question. The best
 * is what a doctor would point at, and the area travels with it so the panel
 * never implies the number is about the service.
 *
 * A refusal - comparable false - is not a zero. It is dropped, because the
 * model declining to compare two photographs says nothing about the patient.
 */
export interface BestArea {
  improvement: number;
  area: string | null;
  areaKey: string | null;
  beforePhotoId: string | null;
  afterPhotoId: string | null;
}

export function bestAreaByPatient(rows: unknown): Map<string, BestArea> {
  const best = new Map<string, BestArea>();
  if (!Array.isArray(rows)) return best;

  for (const row of rows as PatientProgressRow[]) {
    if (!row || typeof row !== "object") continue;
    if (row.comparable === false) continue;
    const id = typeof row.patient_id === "string" ? row.patient_id : "";
    const improvement = numberOrNull(row.improvement);
    if (!id || improvement === null) continue;

    const area = row.matched_area?.trim() || row.area_key?.trim() || null;
    const current = best.get(id);
    if (!current || improvement > current.improvement) {
      best.set(id, {
        improvement, area,
        areaKey: row.area_key?.trim().toLowerCase() || null,
        beforePhotoId: row.before_photo_id ?? null,
        afterPhotoId: row.after_photo_id ?? null,
      });
    }
  }

  return best;
}

/** Mean of a list, rounded to one place, or null when empty. */
function mean(values: number[]): number | null {
  if (!values.length) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

/**
 * Whether the average rating may be shown, and if not, which rule hid it.
 *
 * Order matters. Too few responses is checked first because it is the more
 * honest answer: an average of 5.0 over one response is not "above the bar",
 * it is not an average.
 */
export function gateRating(
  avgRating: number | null,
  ratedCount: number,
  settings: RecommendationSettings,
): RatingWithheld | null {
  if (avgRating === null || ratedCount < Math.max(settings.minResponses, 1)) return "too_few";
  if (avgRating < settings.minRating) return "below_threshold";
  return null;
}

export function summariseRecommendation(
  rows: ServiceUsageRow[],
  progress: unknown,
  settings: RecommendationSettings,
): ServiceRecommendation {
  const safeRows = Array.isArray(rows) ? rows : [];
  // The counts come from the one place that already answers "who had this
  // service", rather than from a second count that could disagree with the
  // Reports tab sitting next to it.
  const rollUp = rollUpServiceUsage(safeRows);
  const best = bestAreaByPatient(progress);

  // Per patient, across the visits at which this service was given.
  const perPatient = new Map<string, {
    name: string; visits: number; first: string | null; last: string | null; ratings: number[];
  }>();

  for (const row of safeRows) {
    // A walk-in with no patient id cannot be shown or measured, and must not
    // merge with every other id-less visit into one fictional person.
    if (!row?.patientId) continue;
    const entry = perPatient.get(row.patientId) ?? {
      name: row.patientName?.trim() || "Unnamed patient",
      visits: 0, first: null, last: null, ratings: [] as number[],
    };
    entry.visits += 1;
    if (row.startTime) {
      if (!entry.first || row.startTime < entry.first) entry.first = row.startTime;
      if (!entry.last || row.startTime > entry.last) entry.last = row.startTime;
    }
    const rating = numberOrNull(row.rating);
    if (rating !== null) entry.ratings.push(rating);
    perPatient.set(row.patientId, entry);
  }

  const candidates: TopPatient[] = [...perPatient.entries()].map(([patientId, p]) => {
    const measured = best.get(patientId) ?? null;
    return {
      patientId,
      patientName: p.name,
      visits: p.visits,
      firstVisit: p.first,
      lastVisit: p.last,
      rating: mean(p.ratings),
      improvement: measured?.improvement ?? null,
      area: measured?.area ?? null,
      areaKey: measured?.areaKey ?? null,
      beforePhotoId: measured?.beforePhotoId ?? null,
      afterPhotoId: measured?.afterPhotoId ?? null,
    };
  });

  // Improvement first, because that is what the panel is for; a measured
  // patient always outranks an unmeasured one. Then their own rating, then how
  // many times they came back, then the name so the order never wobbles
  // between two renders of the same data.
  const excluded = new Set(settings.excludePatientIds ?? []);
  const ranked = [...candidates]
    .filter((c) => !excluded.has(c.patientId))
    .sort((a, b) =>
    (b.improvement ?? -1) - (a.improvement ?? -1)
    || (b.rating ?? -1) - (a.rating ?? -1)
    || b.visits - a.visits
    || a.patientName.localeCompare(b.patientName));

  // Only patients of THIS service count towards the figure, not every patient
  // the Skin Tracker has ever measured.
  const improvements = candidates
    .map((c) => c.improvement)
    .filter((v): v is number => v !== null);

  return {
    patients: rollUp.patients,
    visits: rollUp.appointments,
    avgRating: rollUp.avgRating,
    ratedCount: rollUp.ratedCount,
    ratingWithheld: gateRating(rollUp.avgRating, rollUp.ratedCount, settings),
    avgImprovement: mean(improvements),
    measuredPatients: improvements.length,
    topPatients: ranked.slice(0, TOP_PATIENT_COUNT),
  };
}

/** How long a patient has been coming, in the words a card can print. */
export function visitSpan(first: string | null, last: string | null): string | null {
  if (!first || !last) return null;
  const a = new Date(first);
  const b = new Date(last);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  // Calendar months, not days divided by an average month. Dividing made
  // nineteen days round up to "over 1 month", and shortening the average to
  // compensate turned six real months into five. Counting the months and
  // docking one when the day of the month has not come round yet is the only
  // version that is right at both ends.
  const months = Math.max(0,
    (b.getFullYear() - a.getFullYear()) * 12
    + (b.getMonth() - a.getMonth())
    - (b.getDate() < a.getDate() ? 1 : 0));
  if (months < 1) return "within a month";
  if (months === 1) return "over 1 month";
  if (months < 12) return `over ${months} months`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (!rest) return years === 1 ? "over 1 year" : `over ${years} years`;
  return `over ${years}y ${rest}m`;
}
