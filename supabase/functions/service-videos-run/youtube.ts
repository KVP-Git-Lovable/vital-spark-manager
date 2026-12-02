/**
 * Turning a clinic service into a YouTube search, and a YouTube result into a
 * row worth showing a patient.
 *
 * Kept apart from index.ts so it can be tested under vitest, the way
 * sf-import-demographics/demographics.ts and send-google-review-whatsapp/
 * template.ts already are. Nothing here touches the network.
 *
 * ── Why the search needs cleaning up at all ──
 *
 * The service list was imported from Salesforce and reads like a till roll:
 * "FACE HAIR REDUCTION", "Chin hair reduction (cosmetic treatment )",
 * "CONSULTATION - DR ASHWINI ASHOKAN", "RF under EMLA/LA". Handed to YouTube
 * verbatim, the shouting does no harm but the parenthetical asides and the
 * doctors' names do: a search for a named doctor returns videos of whoever
 * happens to share the name.
 */

export const LANGUAGES = ["en", "hi", "kn"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Under this and it is a clickbait short, not an explanation. */
export const MIN_SECONDS = 45;
/** Over this and it is a conference talk or a livestream, not a waiting-room video. */
export const MAX_SECONDS = 20 * 60;

/**
 * Services no video should be searched for.
 *
 * A consultation is an appointment with a person, not a procedure, and
 * searching a doctor's name returns strangers. These rows stay in the table
 * with no videos rather than with wrong ones.
 */
const SKIP = [
  /\bconsultations?\b/,
  /\bconsult\b/,
  /\bdr\b/,
  /\bdoctor\b/,
  /\breview\b/,
  /\bfollow[\s-]?up\b/,
];

/** What the clinic writes → what a person would type into YouTube. */
export function cleanServiceName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .toLowerCase()
    // "(cosmetic treatment )", "(2)" - the clinic's own bookkeeping, not
    // something anybody films.
    .replace(/\([^)]*\)/g, " ")
    // "RF under EMLA/LA" - a slash is a word break to a search engine, not a
    // character.
    .replace(/[/\\]/g, " ")
    .replace(/[^a-z0-9+\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The query, or null when this service should not be searched at all.
 *
 * The qualifier is doing real work: "laser hair removal" alone returns beauty
 * influencers and salon adverts; adding the clinical word pulls the results
 * towards people explaining a procedure.
 */
export function searchQuery(name: unknown, category?: unknown): string | null {
  const clean = cleanServiceName(name);
  if (clean.length < 3) return null;
  if (SKIP.some((re) => re.test(clean))) return null;

  // "General" is the default on most rows and says nothing; a real category
  // ("LASER HAIR REDUCTION") is worth nothing extra either when it merely
  // repeats the name. Only add one that contributes a word the name lacks.
  const cat = cleanServiceName(category);
  const extra = cat && cat !== "general" && !clean.includes(cat) ? ` ${cat}` : "";

  return `${clean}${extra} dermatology treatment explained`;
}

/** "PT4M13S" → 253. Null when YouTube gave nothing usable. */
export function parseDuration(iso: unknown): number | null {
  if (typeof iso !== "string") return null;
  const m = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso.trim());
  if (!m) return null;
  const [, d, h, min, s] = m;
  // A live stream reports no components at all ("PT0S" is a real zero, "PT" is
  // not a length).
  if (!d && !h && !min && !s) return null;
  return (
    Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0)
  );
}

export interface VideoDetail {
  durationSeconds: number | null;
  embeddable: boolean;
  privacyStatus: string;
  liveBroadcastContent?: string;
}

/**
 * Whether this is something to put in front of a patient.
 *
 * search.list is asked for embeddable videos only, but it has been known to
 * return ones that are not, and a video can stop being embeddable between the
 * search and the next refresh. Checking it again here costs nothing and is the
 * difference between a playing video and a grey "Video unavailable" box in
 * front of a patient.
 */
export function usableVideo(detail: VideoDetail): boolean {
  if (!detail.embeddable) return false;
  if (detail.privacyStatus !== "public") return false;
  if (detail.liveBroadcastContent && detail.liveBroadcastContent !== "none") return false;
  const length = detail.durationSeconds;
  // Deliberately redundant TODAY: `null >= 45` is already false, because null
  // coerces to 0. Keep it. The day somebody sets MIN_SECONDS to 0 - to stop
  // dropping short clips, say - `null >= 0` becomes TRUE and every video whose
  // length could not be read starts being shown to patients. No test can catch
  // that in advance, which is why it is written down here instead.
  if (length === null) return false;
  return length >= MIN_SECONDS && length <= MAX_SECONDS;
}

export interface SearchItem {
  id?: { videoId?: string };
  snippet?: { title?: string; channelTitle?: string; thumbnails?: Record<string, { url?: string }> };
}

export interface ServiceVideoInsert {
  service_id: string;
  video_id: string;
  title: string;
  channel: string;
  thumbnail_url: string | null;
  duration_seconds: number | null;
  language: Language;
  rank: number;
  fetched_at: string;
}

/**
 * Search results + their details → rows.
 *
 * Title and channel are YouTube's own strings. Nothing describes the video
 * except the people who published it, which is the whole reason this feature
 * uses a search API rather than asking a model to name videos.
 */
export function rowsFromSearch(
  serviceId: string,
  language: Language,
  items: SearchItem[],
  details: Map<string, VideoDetail>,
  now: string,
): ServiceVideoInsert[] {
  if (!Array.isArray(items)) return [];
  const rows: ServiceVideoInsert[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const videoId = item?.id?.videoId;
    const title = item?.snippet?.title?.trim();
    if (!videoId || !title) continue;
    // The same video can come back under two languages; the table's unique
    // constraint would catch it, but a duplicate inside one batch makes
    // Postgres reject the whole upsert rather than just the repeat.
    if (seen.has(videoId)) continue;

    const detail = details.get(videoId);
    if (!detail || !usableVideo(detail)) continue;

    seen.add(videoId);
    const thumbs = item.snippet?.thumbnails ?? {};
    rows.push({
      service_id: serviceId,
      video_id: videoId,
      title: title.slice(0, 300),
      channel: (item.snippet?.channelTitle ?? "").trim().slice(0, 200) || "YouTube",
      thumbnail_url: thumbs.medium?.url ?? thumbs.default?.url ?? null,
      duration_seconds: detail.durationSeconds,
      language,
      // Search position. The order YouTube returned them is the relevance
      // ranking, and it is the only ranking available.
      rank: rows.length,
      fetched_at: now,
    });
  }

  return rows;
}
