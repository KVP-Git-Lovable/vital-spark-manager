import { describe, expect, it } from "vitest";
import {
  cleanServiceName, searchQuery, parseDuration, usableVideo, rowsFromSearch,
  MIN_SECONDS, MAX_SECONDS, type VideoDetail,
} from "../../supabase/functions/service-videos-run/youtube";

/**
 * What the clinic's service list becomes when handed to YouTube, and what
 * comes back that is fit to show a patient.
 *
 * Nobody approves these videos before a patient sees them - that is what the
 * clinic asked for - so the filters below are the only thing between a bad
 * result and the screen. They are tested as such.
 */

const detail = (over: Partial<VideoDetail> = {}): VideoDetail => ({
  durationSeconds: 300, embeddable: true, privacyStatus: "public", ...over,
});

describe("cleaning up a service name", () => {
  it("drops the clinic's own bookkeeping from the search", () => {
    // Real rows. Nobody on YouTube films a "(cosmetic treatment )".
    expect(cleanServiceName("Chin hair reduction (cosmetic treatment )")).toBe("chin hair reduction");
    expect(cleanServiceName("FRACTIONAL CO2 LASER-2")).toBe("fractional co2 laser-2");
  });

  it("treats a slash as a word break, because a search engine does", () => {
    expect(cleanServiceName("RF under EMLA/LA")).toBe("rf under emla la");
  });

  it("collapses the shouting and the stray spaces", () => {
    expect(cleanServiceName("  FACE HAIR REDUCTION  ")).toBe("face hair reduction");
    expect(cleanServiceName("Full face hair reduction ")).toBe("full face hair reduction");
  });

  it("copes with anything that is not a name", () => {
    for (const bad of [null, undefined, 42, {}]) expect(cleanServiceName(bad)).toBe("");
  });
});

describe("which services are never searched", () => {
  it("refuses a consultation, which is an appointment and not a procedure", () => {
    expect(searchQuery("CONSULTATION - DR ASHWINI ASHOKAN", "General")).toBeNull();
    expect(searchQuery("COSMETIC CONSULT", "General")).toBeNull();
    expect(searchQuery("CONSULTATION- DR VINDHYA PAI", "General")).toBeNull();
  });

  it("refuses anything carrying a doctor's name", () => {
    // Searching a person's name returns whoever else shares it, which is not
    // something to put in front of a patient unattended.
    expect(searchQuery("CONSULTATION - DR P SURAKSHA", "General")).toBeNull();
  });

  it("refuses a name too short to mean anything", () => {
    expect(searchQuery("DPN", "General")).not.toBeNull();
    expect(searchQuery("A", "General")).toBeNull();
    expect(searchQuery("", "General")).toBeNull();
  });

  it("still searches a real procedure", () => {
    expect(searchQuery("Biopsy for Histopathological Analysis ", "General")).toContain("biopsy");
  });
});

describe("the query itself", () => {
  it("anchors the search in dermatology", () => {
    // "laser hair removal" alone returns beauty influencers and salon ads.
    const q = searchQuery("FACE HAIR REDUCTION", " LASER HAIR REDUCTION");
    expect(q).toContain("dermatology treatment explained");
  });

  it("adds a category that contributes something the name does not", () => {
    const q = searchQuery("PEEL TREATMENT", "Chemical peels");
    expect(q).toContain("chemical peels");
  });

  it("does not repeat the useless default category", () => {
    // 'General' is the category on most rows and says nothing.
    expect(searchQuery("DERMAL FILLERS", "General")).not.toContain("general");
  });

  it("does not repeat a category the name already contains", () => {
    const q = searchQuery("LASER HAIR REDUCTION TREATMENT", "LASER HAIR REDUCTION");
    expect(q).toBe("laser hair reduction treatment dermatology treatment explained");
  });
});

describe("reading a YouTube duration", () => {
  it("reads the shapes YouTube actually sends", () => {
    expect(parseDuration("PT4M13S")).toBe(253);
    expect(parseDuration("PT45S")).toBe(45);
    expect(parseDuration("PT1H2M10S")).toBe(3730);
    expect(parseDuration("PT12M")).toBe(720);
  });

  it("refuses a length that is not one", () => {
    // A live stream sends "PT0S" or no components at all.
    expect(parseDuration("PT")).toBeNull();
    expect(parseDuration("4:13")).toBeNull();
    expect(parseDuration(null)).toBeNull();
    expect(parseDuration(undefined)).toBeNull();
    expect(parseDuration(253)).toBeNull();
  });
});

describe("whether a video is fit to show a patient", () => {
  it("keeps an ordinary explanation", () => {
    expect(usableVideo(detail({ durationSeconds: 300 }))).toBe(true);
  });

  it("refuses one that cannot be embedded", () => {
    // search.list is asked for embeddable only, but it has been known to
    // return others, and a video can stop being embeddable after the search.
    // The alternative is a grey "Video unavailable" box in front of a patient.
    expect(usableVideo(detail({ embeddable: false }))).toBe(false);
  });

  it("refuses one that is no longer public", () => {
    expect(usableVideo(detail({ privacyStatus: "private" }))).toBe(false);
    expect(usableVideo(detail({ privacyStatus: "unlisted" }))).toBe(false);
  });

  it("refuses a live stream", () => {
    expect(usableVideo(detail({ liveBroadcastContent: "live" }))).toBe(false);
    expect(usableVideo(detail({ liveBroadcastContent: "upcoming" }))).toBe(false);
    expect(usableVideo(detail({ liveBroadcastContent: "none" }))).toBe(true);
  });

  it("refuses a clickbait short and a conference talk", () => {
    expect(usableVideo(detail({ durationSeconds: MIN_SECONDS - 1 }))).toBe(false);
    expect(usableVideo(detail({ durationSeconds: MIN_SECONDS }))).toBe(true);
    expect(usableVideo(detail({ durationSeconds: MAX_SECONDS }))).toBe(true);
    expect(usableVideo(detail({ durationSeconds: MAX_SECONDS + 1 }))).toBe(false);
  });

  it("refuses one whose length could not be read", () => {
    expect(usableVideo(detail({ durationSeconds: null }))).toBe(false);
  });
});

describe("turning results into rows", () => {
  const item = (id: string, title = "Explained", channel = "AAD") => ({
    id: { videoId: id },
    snippet: { title, channelTitle: channel, thumbnails: { medium: { url: `https://i.ytimg.com/${id}.jpg` } } },
  });

  it("writes YouTube's own title and channel, not something else's", () => {
    const rows = rowsFromSearch("svc", "en", [item("aaaaaaaaaaa", "Laser hair removal", "Mayo Clinic")],
      new Map([["aaaaaaaaaaa", detail()]]), "2026-12-01T00:00:00Z");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      service_id: "svc", video_id: "aaaaaaaaaaa", title: "Laser hair removal",
      channel: "Mayo Clinic", language: "en", rank: 0, duration_seconds: 300,
      thumbnail_url: "https://i.ytimg.com/aaaaaaaaaaa.jpg",
    });
  });

  it("keeps the order YouTube returned, which is the relevance ranking", () => {
    const rows = rowsFromSearch("svc", "en",
      [item("aaaaaaaaaaa"), item("bbbbbbbbbbb"), item("ccccccccccc")],
      new Map([["aaaaaaaaaaa", detail()], ["bbbbbbbbbbb", detail()], ["ccccccccccc", detail()]]),
      "2026-12-01T00:00:00Z");
    expect(rows.map((r) => r.rank)).toEqual([0, 1, 2]);
  });

  it("numbers the kept videos, not the ones it threw away", () => {
    // A gap in rank would put a video at position 1 with nothing at 0.
    const rows = rowsFromSearch("svc", "en",
      [item("aaaaaaaaaaa"), item("bbbbbbbbbbb"), item("ccccccccccc")],
      new Map([
        ["aaaaaaaaaaa", detail({ durationSeconds: 5 })],
        ["bbbbbbbbbbb", detail()],
        ["ccccccccccc", detail()],
      ]),
      "2026-12-01T00:00:00Z");
    expect(rows.map((r) => [r.video_id, r.rank])).toEqual([["bbbbbbbbbbb", 0], ["ccccccccccc", 1]]);
  });

  it("drops a result with no details, rather than guessing it is fine", () => {
    const rows = rowsFromSearch("svc", "en", [item("aaaaaaaaaaa")], new Map(), "2026-12-01T00:00:00Z");
    expect(rows).toEqual([]);
  });

  it("drops the same video arriving twice", () => {
    // The unique constraint would otherwise reject the whole batch, losing
    // every other video for that service too.
    const rows = rowsFromSearch("svc", "en", [item("aaaaaaaaaaa"), item("aaaaaaaaaaa")],
      new Map([["aaaaaaaaaaa", detail()]]), "2026-12-01T00:00:00Z");
    expect(rows).toHaveLength(1);
  });

  it("falls back to a channel name rather than storing an empty one", () => {
    const rows = rowsFromSearch("svc", "en", [item("aaaaaaaaaaa", "T", "")],
      new Map([["aaaaaaaaaaa", detail()]]), "2026-12-01T00:00:00Z");
    expect(rows[0].channel).toBe("YouTube");
  });

  it("skips a result with no id or no title", () => {
    const rows = rowsFromSearch("svc", "en",
      [{ snippet: { title: "No id" } }, { id: { videoId: "aaaaaaaaaaa" }, snippet: { title: "" } }],
      new Map([["aaaaaaaaaaa", detail()]]), "2026-12-01T00:00:00Z");
    expect(rows).toEqual([]);
  });

  it("copes with no results at all", () => {
    expect(rowsFromSearch("svc", "en", [], new Map(), "2026-12-01T00:00:00Z")).toEqual([]);
    expect(rowsFromSearch("svc", "en", null as never, new Map(), "2026-12-01T00:00:00Z")).toEqual([]);
  });
});
