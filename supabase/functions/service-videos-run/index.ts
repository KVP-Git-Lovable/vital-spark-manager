import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import {
  LANGUAGES, rowsFromSearch, searchQuery, parseDuration,
  type Language, type SearchItem, type ServiceVideoInsert, type VideoDetail,
} from "./youtube.ts";

/**
 * Educational YouTube videos for each service, found without anybody clicking.
 *
 * The clinic asked for a videos section in the patient article view that fills
 * itself, so a doctor can turn the screen round and show somebody what a
 * treatment looks like. This is the half that does the finding.
 *
 * ── Why the YouTube API and not the AI that writes the articles ──
 *
 * A video id is eleven opaque characters. Asked to name videos, a language
 * model invents them, and an invented id does not fail - it resolves to some
 * other real video. In a clinic that means a patient being shown anything at
 * all. Every title and channel written to the table here is YouTube's own
 * string, read back from the API; nothing describes a video except the people
 * who published it.
 *
 * ── Why it stops long before the work is done ──
 *
 * search.list costs 100 quota units against a free daily allowance of 10,000,
 * so the whole day buys 100 searches. Three languages per service means ~33
 * services a day and about three days to cover all 82. There is no way to go
 * faster, so this does not try: it asks service_videos_due for the next few,
 * does them, and stops. The queue drains itself - a service drops out once it
 * has been fetched inside the refresh window - so a daily run costs nothing
 * once everything is covered.
 *
 * ── Why it takes no instructions from its caller ──
 *
 * Same reasoning as skin-progress-run: the scheduled job authenticates through
 * public.sf_fire_function, which carries the public anon key. So this function
 * accepts NO caller-supplied parameters. The worst an outsider who finds the
 * URL can do is spend today's YouTube quota early.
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

const API = "https://www.googleapis.com/youtube/v3";

/** Services per run. 3 searches each = 300 units; 8 services is 2,400 of 10,000. */
const SERVICES_PER_RUN = 8;
/** Results asked for per language. Five is plenty to show in a tab. */
const PER_LANGUAGE = 5;
/** Re-search a service this often, so a dead channel does not sit there forever. */
const STALE_DAYS = 30;
/** Stop starting work here; sf_fire_function gives up at 150s. */
const RUN_BUDGET_MS = 90_000;

async function youtube(path: string, params: Record<string, string>, key: string) {
  const query = new URLSearchParams({ ...params, key });
  const response = await fetch(`${API}/${path}?${query}`);
  // The house pattern from comms-twilio-balance: parse what came back, never
  // throw on a body that is not JSON, never echo the key.
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

/** The reason YouTube gave, flattened to one line worth storing. */
function describe(body: unknown): string {
  const error = (body as { error?: { message?: string; errors?: { reason?: string }[] } })?.error;
  const reason = error?.errors?.[0]?.reason;
  const message = error?.message;
  return [reason, message].filter(Boolean).join(": ").slice(0, 500) || "YouTube refused the request";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const deadline = Date.now() + RUN_BUDGET_MS;

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("YOUTUBE_API_KEY");
  if (!url || !serviceKey) return json({ error: "Supabase is not configured" }, 500);
  if (!apiKey) return json({ error: "youtube_not_configured" }, 503);

  const admin = createClient(url, serviceKey);

  const { data: due, error: queueError } = await admin
    .rpc("service_videos_due", { _limit: SERVICES_PER_RUN, _stale_days: STALE_DAYS });
  if (queueError) return json({ error: queueError.message }, 500);

  const services = (due ?? []) as { service_id: string; service_name: string; service_category: string }[];
  const now = new Date().toISOString();
  const report = {
    services_considered: services.length,
    searched: 0, skipped: 0, videos_written: 0, failed: 0,
    stopped: null as string | null,
  };

  for (const service of services) {
    if (Date.now() > deadline) {
      report.stopped = "Out of time; the queue keeps the rest for the next run";
      break;
    }

    const query = searchQuery(service.service_name, service.service_category);
    if (!query) {
      // A consultation or a named doctor. Deliberately left with no videos
      // rather than wrong ones - see SKIP in youtube.ts. Recorded all the
      // same, or the queue offers it again tomorrow for ever.
      report.skipped += 1;
      await admin.from("service_video_searches").upsert({
        service_id: service.service_id, searched_at: now, found: 0, skipped: true,
      }, { onConflict: "service_id" });
      continue;
    }

    const rows: ServiceVideoInsert[] = [];

    for (const language of LANGUAGES) {
      if (Date.now() > deadline) break;

      const found = await youtube("search", {
        part: "snippet", type: "video", q: query,
        maxResults: String(PER_LANGUAGE),
        // The safety levers, applied at the search rather than afterwards.
        videoEmbeddable: "true", safeSearch: "strict",
        relevanceLanguage: language, videoDuration: "medium",
      }, apiKey);

      if (!found.ok) {
        // Quota is a "come back tomorrow", not a fault: record it and stop,
        // because every further search today returns the same thing.
        await admin.from("service_videos_state").upsert({
          id: "youtube", reason: describe(found.body),
          status_code: found.status, updated_at: new Date().toISOString(),
        });
        report.failed += 1;
        report.stopped = `YouTube returned ${found.status}`;
        break;
      }

      report.searched += 1;
      const items = (found.body as { items?: SearchItem[] }).items ?? [];
      const ids = items.map((i) => i?.id?.videoId).filter(Boolean) as string[];
      if (!ids.length) continue;

      // One unit for up to fifty ids, against a hundred for the search. The
      // real length and a second embeddable check are worth that.
      const detail = await youtube("videos", {
        part: "contentDetails,status,snippet", id: ids.join(","),
      }, apiKey);
      if (!detail.ok) { report.failed += 1; continue; }

      const details = new Map<string, VideoDetail>();
      for (const v of ((detail.body as { items?: Record<string, never>[] }).items ?? []) as {
        id?: string;
        contentDetails?: { duration?: string };
        status?: { embeddable?: boolean; privacyStatus?: string };
        snippet?: { liveBroadcastContent?: string };
      }[]) {
        if (!v?.id) continue;
        details.set(v.id, {
          durationSeconds: parseDuration(v.contentDetails?.duration),
          embeddable: v.status?.embeddable !== false,
          privacyStatus: v.status?.privacyStatus ?? "public",
          liveBroadcastContent: v.snippet?.liveBroadcastContent,
        });
      }

      rows.push(...rowsFromSearch(service.service_id, language as Language, items, details, now));
    }

    if (report.stopped?.startsWith("YouTube returned")) break;

    // One service's videos land together, so a half-written service cannot be
    // read as a finished one. Dropping a repeat across languages matters: the
    // unique constraint would otherwise reject the whole batch.
    const unique = new Map(rows.map((r) => [r.video_id, r]));
    if (unique.size) {
      const { error } = await admin
        .from("service_videos")
        .upsert([...unique.values()], { onConflict: "service_id,video_id" });
      if (error) { report.failed += 1; continue; }
      report.videos_written += unique.size;
    }

    // Recorded whether anything was found or not. A service with no suitable
    // video has still been searched, and if that is not written down the queue
    // hands it back tomorrow and spends the quota on the same empty search.
    await admin.from("service_video_searches").upsert({
      service_id: service.service_id, searched_at: now, found: unique.size, skipped: false,
    }, { onConflict: "service_id" });
  }

  if (!report.stopped && !report.failed) {
    await admin.from("service_videos_state").upsert({
      id: "youtube", reason: `Ran cleanly: ${report.videos_written} videos across ${report.searched} searches`,
      status_code: 200, updated_at: new Date().toISOString(),
    });
  }

  return json(report);
});
