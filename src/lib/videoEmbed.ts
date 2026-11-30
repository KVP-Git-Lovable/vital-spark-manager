/**
 * Turning a video link into something that plays in the room.
 *
 * An article's resources already carry a `video` kind, but a video with a URL
 * rather than an uploaded file renders as a plain hyperlink today - so a
 * YouTube link sends the doctor out to YouTube mid-consultation, adverts,
 * related videos and all. This resolves the handful of hosts worth embedding
 * and returns null for everything else, which keeps the existing link
 * behaviour for anything unrecognised.
 *
 * ── Why this is fussy about the URL ──
 *
 * The result goes straight into an iframe `src`, and the URL comes out of an
 * article's jsonb, which a clinician typed. So the host is compared against an
 * exact list rather than with `includes`, which would accept
 * "youtube.com.example.net"; the id is pulled out and re-escaped into a URL
 * this file builds, so nothing from the article is ever concatenated into the
 * src; and only https is embedded, because an http frame would be blocked as
 * mixed content anyway and is not worth the doubt.
 */

export type VideoProvider = "youtube" | "vimeo";

export interface EmbeddableVideo {
  provider: VideoProvider;
  /** Built here from the id, never taken from the input. */
  embedUrl: string;
  id: string;
}

const YOUTUBE_HOSTS = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com",
]);
const YOUTUBE_SHORT_HOSTS = new Set(["youtu.be", "www.youtu.be"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

/** YouTube ids are 11 characters of this alphabet; the bound is kept loose but the alphabet is not. */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,24}$/;
const VIMEO_ID = /^[0-9]{6,12}$/;

/** The path segment after a known prefix, e.g. /embed/<id> or /shorts/<id>. */
function segmentAfter(parts: string[], prefix: string): string | null {
  const i = parts.indexOf(prefix);
  return i >= 0 && parts[i + 1] ? parts[i + 1] : null;
}

/**
 * The video a URL points at, or null if it is not one this can play.
 *
 * Null is not a failure - it means "show it as a link", which is what the
 * article did before and what a page of further reading should still do.
 */
export function embeddableVideo(raw: unknown): EmbeddableVideo | null {
  if (typeof raw !== "string" || !raw.trim()) return null;

  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  // http would be blocked as mixed content on an https app, and a
  // javascript: or data: URL must never reach an iframe src.
  if (url.protocol !== "https:") return null;

  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (YOUTUBE_SHORT_HOSTS.has(host)) {
    return youtube(parts[0] ?? null);
  }

  if (YOUTUBE_HOSTS.has(host)) {
    return youtube(
      url.searchParams.get("v")
        ?? segmentAfter(parts, "embed")
        ?? segmentAfter(parts, "shorts")
        ?? segmentAfter(parts, "live")
        ?? null,
    );
  }

  if (VIMEO_HOSTS.has(host)) {
    // vimeo.com/123456789 and player.vimeo.com/video/123456789
    const id = segmentAfter(parts, "video") ?? parts[0] ?? null;
    if (!id || !VIMEO_ID.test(id)) return null;
    return { provider: "vimeo", id, embedUrl: `https://player.vimeo.com/video/${id}` };
  }

  return null;
}

function youtube(id: string | null): EmbeddableVideo | null {
  if (!id || !YOUTUBE_ID.test(id)) return null;
  // nocookie, and rel=0 so the clinic's screen does not offer a patient
  // somebody else's videos the moment one finishes.
  return {
    provider: "youtube",
    id,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
  };
}

/** What to call it on screen when the resource has no title of its own. */
export const VIDEO_PROVIDER_LABEL: Record<VideoProvider, string> = {
  youtube: "YouTube video",
  vimeo: "Vimeo video",
};
