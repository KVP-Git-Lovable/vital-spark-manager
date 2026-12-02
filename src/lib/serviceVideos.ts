import { embeddableVideo } from "@/lib/videoEmbed";
import type { KnowledgeResource } from "@/lib/knowledge";

/**
 * The automatically-found YouTube videos for one service.
 *
 * These are not article resources. An article's resources are doctor-reviewed
 * clinical content, snapshotted immutably on every write; these are the result
 * of a search that runs on a schedule, and they get their own table so a
 * refresh cannot rewrite an article's review history.
 *
 * What they share is the PLAYER. Rather than teach the patient view a second
 * kind of video, a row is turned into the same KnowledgeResource shape the
 * viewer already renders, so `embeddableVideo` stays the single gatekeeper for
 * what may be put in a frame. A row whose id does not survive that check is
 * dropped rather than rendered as a dead black rectangle - which is what would
 * happen if the table were trusted to hold only sane ids.
 */

export interface ServiceVideoRow {
  id: string;
  video_id: string | null;
  title: string | null;
  channel: string | null;
  thumbnail_url?: string | null;
  duration_seconds?: number | null;
  language?: string | null;
  rank?: number | null;
  hidden_at?: string | null;
}

/** What the clinic's own videos are listed under, once there are also found ones. */
export const FOUND_VIDEO_HEADING = "More from YouTube";

/**
 * Rows → the resources the patient viewer already knows how to play.
 *
 * Ordered by the search position the runner recorded, so the most relevant
 * result plays first; ties fall back to the title so the order is stable
 * between renders rather than whatever Postgres returned.
 */
export function serviceVideoResources(rows: unknown): KnowledgeResource[] {
  if (!Array.isArray(rows)) return [];

  const kept: { resource: KnowledgeResource; rank: number; title: string }[] = [];

  for (const row of rows as ServiceVideoRow[]) {
    if (!row || typeof row !== "object") continue;

    // A doctor took this one down. The row survives so the next search cannot
    // put it back, which is exactly why this check cannot be left to the query.
    if (row.hidden_at) continue;

    const id = typeof row.video_id === "string" ? row.video_id.trim() : "";
    const title = typeof row.title === "string" ? row.title.trim() : "";
    // The row id becomes the React key and the resource id; without one the
    // list would remount every render.
    if (!id || !title || typeof row.id !== "string" || !row.id) continue;

    // Built from the id, then checked. The URL never comes from the database.
    const url = `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
    if (!embeddableVideo(url)) continue;

    const channel = typeof row.channel === "string" ? row.channel.trim() : "";

    kept.push({
      rank: Number.isFinite(Number(row.rank)) ? Number(row.rank) : 0,
      title,
      resource: {
        id: row.id,
        kind: "video",
        title,
        url,
        // The caption under the player. Naming the channel is the one thing
        // that lets a doctor tell a dermatology college from another clinic's
        // advert at a glance, without opening it.
        note: channel ? `${title} · ${channel}` : title,
      },
    });
  }

  return kept
    .sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title))
    .map((k) => k.resource);
}
