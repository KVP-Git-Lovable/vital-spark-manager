import { describe, expect, it } from "vitest";
import { serviceVideoResources, type ServiceVideoRow } from "./serviceVideos";

/**
 * The videos a search found for a service, on their way to the patient view.
 *
 * These appear with nobody approving them, which is what the clinic asked for.
 * That makes the two refusals below the only things standing between a bad row
 * and a patient looking at it, so they are tested harder than the happy path.
 */

const row = (over: Partial<ServiceVideoRow> = {}): ServiceVideoRow => ({
  id: "r1",
  video_id: "dQw4w9WgXcQ",
  title: "Laser hair removal explained",
  channel: "American Academy of Dermatology",
  rank: 0,
  hidden_at: null,
  ...over,
});

describe("turning a row into something the player accepts", () => {
  it("builds a YouTube resource the existing viewer can render", () => {
    const [video] = serviceVideoResources([row()]);
    expect(video.kind).toBe("video");
    expect(video.title).toBe("Laser hair removal explained");
    expect(video.url).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(video.id).toBe("r1");
  });

  it("names the channel under the video", () => {
    // The one thing that lets a doctor tell a dermatology college from
    // another clinic's advert without opening it.
    const [video] = serviceVideoResources([row()]);
    expect(video.note).toBe("Laser hair removal explained · American Academy of Dermatology");
  });

  it("falls back to the title when the channel is missing", () => {
    const [video] = serviceVideoResources([row({ channel: "" })]);
    expect(video.note).toBe("Laser hair removal explained");
  });

  it("builds the address from the id and never from the row", () => {
    // Nothing in the table is a URL. If a row ever carried one it would not
    // be reachable from here, which is the point.
    const [video] = serviceVideoResources([row({ video_id: "abc123XYZ_-" })]);
    expect(video.url).toBe("https://www.youtube.com/watch?v=abc123XYZ_-");
  });
});

describe("what never reaches a patient", () => {
  it("drops a video a doctor removed", () => {
    // The row is KEPT in the table on purpose, so the next search cannot put
    // the video back. That makes this filter the thing doing the hiding.
    expect(serviceVideoResources([row({ hidden_at: "2026-12-01T10:00:00Z" })])).toEqual([]);
  });

  it("drops an id the player would refuse, instead of framing a dead video", () => {
    // embeddableVideo is the single gatekeeper. A row whose id fails it would
    // otherwise render as a black rectangle a doctor cannot explain.
    expect(serviceVideoResources([row({ video_id: "../../etc/passwd" })])).toEqual([]);
    expect(serviceVideoResources([row({ video_id: "no" })])).toEqual([]);
    expect(serviceVideoResources([row({ video_id: "" })])).toEqual([]);
  });

  it("drops a row with no title", () => {
    expect(serviceVideoResources([row({ title: "   " })])).toEqual([]);
    expect(serviceVideoResources([row({ title: null })])).toEqual([]);
  });

  it("drops a row with no id of its own", () => {
    expect(serviceVideoResources([row({ id: "" as string })])).toEqual([]);
  });

  it("keeps the good rows when a bad one sits among them", () => {
    const out = serviceVideoResources([
      row({ id: "a", video_id: "aaaaaaaaaaa", rank: 0 }),
      row({ id: "b", video_id: "!!", rank: 1 }),
      row({ id: "c", video_id: "ccccccccccc", rank: 2 }),
    ]);
    expect(out.map((v) => v.id)).toEqual(["a", "c"]);
  });
});

describe("the order they play in", () => {
  it("puts the best search result first", () => {
    // The titles sort the OPPOSITE way to the ranks on purpose. With A/B/C
    // titles matching A/B/C ranks this test passed whether the ranking was
    // used or not, which is a cheerful way to check nothing.
    const out = serviceVideoResources([
      row({ id: "third", video_id: "ccccccccccc", title: "Apple", rank: 2 }),
      row({ id: "first", video_id: "aaaaaaaaaaa", title: "Zebra", rank: 0 }),
      row({ id: "second", video_id: "bbbbbbbbbbb", title: "Middle", rank: 1 }),
    ]);
    expect(out.map((v) => v.id)).toEqual(["first", "second", "third"]);
  });

  it("breaks a tie by title so the order does not change between renders", () => {
    const out = serviceVideoResources([
      row({ id: "z", video_id: "zzzzzzzzzzz", title: "Zinc", rank: 1 }),
      row({ id: "a", video_id: "aaaaaaaaaaa", title: "Aftercare", rank: 1 }),
    ]);
    expect(out.map((v) => v.id)).toEqual(["a", "z"]);
  });

  it("treats a missing rank as the front rather than dropping the row", () => {
    // Titles again chosen to disagree with the ranks, so sorting by title
    // alone would put these the other way round.
    const out = serviceVideoResources([
      row({ id: "ranked", video_id: "bbbbbbbbbbb", title: "Aftercare", rank: 5 }),
      row({ id: "unranked", video_id: "aaaaaaaaaaa", title: "Zinc", rank: null }),
    ]);
    expect(out.map((v) => v.id)).toEqual(["unranked", "ranked"]);
  });
});

describe("rubbish input", () => {
  it("copes with anything that is not a list of rows", () => {
    for (const bad of [null, undefined, {}, "rows", 7, []]) {
      expect(serviceVideoResources(bad)).toEqual([]);
    }
  });

  it("steps over a null in the middle of a list", () => {
    const out = serviceVideoResources([null, row(), undefined]);
    expect(out).toHaveLength(1);
  });
});
