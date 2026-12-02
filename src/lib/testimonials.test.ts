import { describe, expect, it } from "vitest";
import {
  publishedTestimonials, statementPreview, TESTIMONIAL_PREVIEW, STATEMENT_PREVIEW_CHARS,
  type TestimonialRow,
} from "./testimonials";

/**
 * The only patient content this app shows as promotion.
 *
 * So the tests that earn their place are the refusals: an unpublished draft, a
 * picture of a patient with no words attached, and a video address that will
 * not play.
 */

const row = (over: Partial<TestimonialRow> = {}): TestimonialRow => ({
  id: "t1",
  patient_id: "p1",
  patient_name: "Asha Rao",
  statement: "My skin cleared up over four months and I finally stopped covering it.",
  photo_url: "https://cdn.test/asha.jpg",
  video_url: null,
  is_published: true,
  sort_order: 0,
  created_at: "2026-06-01T00:00:00Z",
  ...over,
});

describe("what is shown", () => {
  it("keeps a published testimonial with its words and picture", () => {
    const [t] = publishedTestimonials([row()]);
    expect(t.patientName).toBe("Asha Rao");
    expect(t.statement).toContain("My skin cleared up");
    expect(t.photoUrl).toBe("https://cdn.test/asha.jpg");
  });

  it("plays a video the player accepts", () => {
    const [t] = publishedTestimonials([row({ video_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" })]);
    expect(t.videoEmbedUrl).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });

  it("names the clinic rather than nobody when the patient name is missing", () => {
    const [t] = publishedTestimonials([row({ patient_name: null })]);
    expect(t.patientName).toBe("A patient of the clinic");
  });
});

describe("what is refused", () => {
  it("shows nothing until it is published", () => {
    // Typed in one sitting and often half-finished. Nothing goes out by
    // default.
    expect(publishedTestimonials([row({ is_published: false })])).toEqual([]);
    expect(publishedTestimonials([row({ is_published: null })])).toEqual([]);
  });

  it("refuses a picture of a patient with no words attached", () => {
    // That is a photograph being used as advertising, which is the exact
    // thing this table exists to prevent.
    expect(publishedTestimonials([row({ statement: "" })])).toEqual([]);
    expect(publishedTestimonials([row({ statement: "   " })])).toEqual([]);
    expect(publishedTestimonials([row({ statement: null })])).toEqual([]);
  });

  it("does not offer a video address that will not play", () => {
    // A clinic pasting a Drive link gets no player rather than a dead frame.
    const [t] = publishedTestimonials([row({ video_url: "https://drive.google.com/file/d/abc/view" })]);
    expect(t.videoEmbedUrl).toBeNull();
  });

  it("treats a blank picture as no picture", () => {
    expect(publishedTestimonials([row({ photo_url: "   " })])[0].photoUrl).toBeNull();
    expect(publishedTestimonials([row({ photo_url: null })])[0].photoUrl).toBeNull();
  });

  it("copes with rubbish", () => {
    for (const bad of [null, undefined, {}, "rows", [null], [{}]]) {
      expect(publishedTestimonials(bad)).toEqual([]);
    }
  });
});

describe("the order the clinic chose", () => {
  it("honours sort_order", () => {
    const out = publishedTestimonials([
      row({ id: "c", sort_order: 2 }),
      row({ id: "a", sort_order: 0 }),
      row({ id: "b", sort_order: 1 }),
    ]);
    expect(out.map((t) => t.id)).toEqual(["a", "b", "c"]);
  });

  it("puts a newly recorded one first within a tie, so nobody has to renumber", () => {
    const out = publishedTestimonials([
      row({ id: "old", sort_order: 0, created_at: "2026-01-01T00:00:00Z" }),
      row({ id: "new", sort_order: 0, created_at: "2026-09-01T00:00:00Z" }),
    ]);
    expect(out.map((t) => t.id)).toEqual(["new", "old"]);
  });

  it("returns them all, leaving the panel to decide how many to show", () => {
    // The panel shows five and offers "read more"; the cut is not made here,
    // or "read more" would have nothing left to open.
    const rows = Array.from({ length: 9 }, (_, i) => row({ id: `t${i}`, sort_order: i }));
    const out = publishedTestimonials(rows);
    expect(out).toHaveLength(9);
    expect(out.length).toBeGreaterThan(TESTIMONIAL_PREVIEW);
  });
});

describe("shortening a long statement", () => {
  it("leaves a short one alone", () => {
    expect(statementPreview("Short and sweet.")).toBe("Short and sweet.");
  });

  it("cuts on a word boundary", () => {
    const long = "word ".repeat(80).trim();
    const out = statementPreview(long);
    expect(out.endsWith("…")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(STATEMENT_PREVIEW_CHARS + 1);
    expect(out).not.toMatch(/wor…$/);
  });

  it("still cuts a statement with no spaces in it at all", () => {
    const out = statementPreview("x".repeat(400));
    expect(out).toHaveLength(STATEMENT_PREVIEW_CHARS + 1);
  });

  it("does not leave a stub when the only space is near the start", () => {
    // "A" then 300 characters: cutting at that space would leave "A…".
    const out = statementPreview(`A ${"x".repeat(400)}`);
    expect(out.length).toBeGreaterThan(10);
  });
});
