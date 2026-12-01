import { describe, expect, it } from "vitest";
import { splitPatientMedia } from "./patientMedia";
import type { KnowledgeResource } from "@/lib/knowledge";

/**
 * Which of an article's resources a patient can look at.
 *
 * The tab bar and the article body both read this. They have to agree, or
 * the clinic gets a Videos tab that opens on nothing - which is exactly what
 * would happen today, because every "video" the clinic has is a web page.
 */

const r = (over: Partial<KnowledgeResource>): KnowledgeResource =>
  ({ id: "r1", kind: "link", title: "A thing", ...over } as KnowledgeResource);

describe("what counts as a video", () => {
  it("does not count a web page filed as a video", () => {
    // All three published articles do exactly this, and one of them is
    // titled "embedded educational video". It is a page. It cannot play.
    const { videos, links } = splitPatientMedia([
      r({ kind: "video", title: "AAD: Laser hair removal preparation — embedded educational video",
          url: "https://www.aad.org/public/cosmetic/hair-removal" }),
    ]);
    expect(videos).toHaveLength(0);
    expect(links).toHaveLength(1);
    expect(links[0].title).toMatch(/embedded educational video/);
  });

  it("counts a YouTube link", () => {
    const { videos } = splitPatientMedia([
      r({ kind: "video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
    ]);
    expect(videos).toHaveLength(1);
  });

  it("counts an uploaded video, which needs no URL at all", () => {
    const { videos } = splitPatientMedia([r({ kind: "video", path: "a/b/clip.mp4" })]);
    expect(videos).toHaveLength(1);
  });

  it("drops a video with neither a file nor a playable address", () => {
    const { videos, links } = splitPatientMedia([r({ kind: "video", title: "Nothing here" })]);
    expect(videos).toHaveLength(0);
    // No URL either, so it is not offered as reading. Rendering it would be
    // a row that does nothing when clicked.
    expect(links).toHaveLength(0);
  });
});

describe("what counts as a picture", () => {
  it("counts an uploaded picture and a pasted one", () => {
    const { pictures } = splitPatientMedia([
      r({ id: "a", kind: "image", path: "x/y/diagram.png" }),
      r({ id: "b", kind: "image", url: "https://example.test/diagram.png" }),
    ]);
    expect(pictures).toHaveLength(2);
  });

  it("drops a picture with nothing to fetch", () => {
    const { pictures, links } = splitPatientMedia([r({ kind: "image", title: "ghost" })]);
    expect(pictures).toHaveLength(0);
    expect(links).toHaveLength(0);
  });
});

describe("everything else", () => {
  it("offers a plain link as reading", () => {
    const { links } = splitPatientMedia([r({ kind: "link", url: "https://example.test/paper" })]);
    expect(links).toHaveLength(1);
  });

  it("decides each resource exactly once", () => {
    // Three filters could show one resource twice, or drop it between two
    // conditions that disagree. One pass cannot.
    const input = [
      r({ id: "1", kind: "image", path: "p.png" }),
      r({ id: "2", kind: "video", url: "https://youtu.be/dQw4w9WgXcQ" }),
      r({ id: "3", kind: "video", url: "https://www.aad.org/page" }),
      r({ id: "4", kind: "link", url: "https://example.test/x" }),
      r({ id: "5", kind: "image" }),
    ];
    const { pictures, videos, links } = splitPatientMedia(input);
    const seen = [...pictures, ...videos, ...links].map((x) => x.id);
    expect(seen).toHaveLength(new Set(seen).size);
    expect(seen.sort()).toEqual(["1", "2", "3", "4"]);
  });

  it("copes with nothing at all", () => {
    for (const empty of [[], null, undefined, "not an array", {}]) {
      const out = splitPatientMedia(empty);
      expect(out.pictures).toEqual([]);
      expect(out.videos).toEqual([]);
      expect(out.links).toEqual([]);
    }
  });
});
