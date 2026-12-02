import { embeddableVideo } from "@/lib/videoEmbed";

/**
 * Testimonials, as recorded with a patient under their own record.
 *
 * These are the one piece of patient content the app shows as promotion, and
 * the reason that is defensible is where they are entered: somebody sat with
 * the patient, took their words, and attached the picture and video the
 * patient agreed to give. The act of entering one IS the consent event. That
 * is why nothing here is derived, scraped from feedback, or generated - a row
 * exists because a person made it exist.
 *
 * Two consequences the code enforces:
 *
 * - Nothing shows until `is_published` is turned on. A testimonial is typed in
 *   one sitting and may be half-finished.
 * - A statement is required. A testimonial with a picture and no words is a
 *   photograph of a patient being used as advertising, which is the thing this
 *   table exists to avoid.
 */

export interface TestimonialRow {
  id: string;
  patient_id?: string | null;
  service_id?: string | null;
  statement: string | null;
  photo_url?: string | null;
  video_url?: string | null;
  is_published?: boolean | null;
  sort_order?: number | null;
  created_at?: string | null;
  /** Joined in for display; never written by the testimonial itself. */
  patient_name?: string | null;
}

export interface Testimonial {
  id: string;
  patientId: string | null;
  patientName: string;
  statement: string;
  photoUrl: string | null;
  /** Only set when the address will actually play. */
  videoEmbedUrl: string | null;
  createdAt: string | null;
}

/** How many a panel shows before "read more". */
export const TESTIMONIAL_PREVIEW = 5;

/** Longest a statement may be before a card truncates it. */
export const STATEMENT_PREVIEW_CHARS = 240;

/**
 * The published ones, in the order the clinic put them.
 *
 * Ordered by sort_order so a clinic can promote its best, then newest first
 * within a tie, so a freshly recorded testimonial appears without anybody
 * having to renumber the others.
 */
export function publishedTestimonials(rows: unknown): Testimonial[] {
  if (!Array.isArray(rows)) return [];

  const kept: { t: Testimonial; order: number; created: string }[] = [];

  for (const row of rows as TestimonialRow[]) {
    if (!row || typeof row !== "object") continue;
    if (!row.is_published) continue;
    if (typeof row.id !== "string" || !row.id) continue;

    const statement = typeof row.statement === "string" ? row.statement.trim() : "";
    // No words, no testimonial - see the note above.
    if (!statement) continue;

    const video = embeddableVideo(row.video_url);
    const photo = typeof row.photo_url === "string" && row.photo_url.trim() ? row.photo_url.trim() : null;

    kept.push({
      order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
      created: typeof row.created_at === "string" ? row.created_at : "",
      t: {
        id: row.id,
        patientId: typeof row.patient_id === "string" ? row.patient_id : null,
        patientName: row.patient_name?.trim() || "A patient of the clinic",
        statement,
        photoUrl: photo,
        videoEmbedUrl: video?.embedUrl ?? null,
        createdAt: row.created_at ?? null,
      },
    });
  }

  return kept
    .sort((a, b) => a.order - b.order || b.created.localeCompare(a.created))
    .map((k) => k.t);
}

/** Shortened for a card, on a word boundary, with the full text still available. */
export function statementPreview(statement: string, limit = STATEMENT_PREVIEW_CHARS): string {
  const text = statement.trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  // Mid-word is worse than slightly shorter, but a statement with no spaces at
  // all must still be cut somewhere.
  return `${(lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
