import { describe, expect, it } from "vitest";
import { handoutStoragePath, pdfPageSlices } from "./handoutPdf";

/**
 * Cutting one tall photograph of the handout into A4 pages.
 *
 * The failure modes here are quiet ones. An off-by-one repeats a thin band of
 * text at every page join; stretching the short last slice to a full page puts
 * the footer floating in the middle of a half-empty sheet. Neither throws, and
 * both are only visible once somebody has printed it or sent it to a patient.
 */

/** A4 is 210 × 297mm, so a page is 1.414 times as tall as it is wide. */
const pageHeightFor = (width: number) => Math.floor((width * 297) / 210);

describe("cutting the document into pages", () => {
  it("gives one page to a document that fits on one", () => {
    const w = 1588;
    expect(pdfPageSlices(w, pageHeightFor(w) - 10)).toHaveLength(1);
  });

  it("gives two to a document a little taller than one page", () => {
    const w = 1588;
    expect(pdfPageSlices(w, pageHeightFor(w) + 10)).toHaveLength(2);
  });

  it("does not add an empty page to a document that fits exactly", () => {
    const w = 1588;
    expect(pdfPageSlices(w, pageHeightFor(w))).toHaveLength(1);
  });

  it("covers every pixel once, with no overlap and no gap", () => {
    // The whole point: a repeated band at a page join is a duplicated line of
    // text, and a gap is a lost one.
    const w = 1588;
    const h = pageHeightFor(w) * 3 + 137;
    const slices = pdfPageSlices(w, h);
    expect(slices[0].top).toBe(0);
    for (let i = 1; i < slices.length; i++) {
      expect(slices[i].top).toBe(slices[i - 1].top + slices[i - 1].height);
    }
    const last = slices[slices.length - 1];
    expect(last.top + last.height).toBe(h);
  });

  it("leaves the last page short rather than padding it to full height", () => {
    const w = 1588;
    const page = pageHeightFor(w);
    const slices = pdfPageSlices(w, page + 100);
    expect(slices[1].height).toBe(100);
    // ...and tells jsPDF to draw it at the matching height, so the footer sits
    // where the content ends instead of halfway down a blank sheet.
    expect(slices[1].heightMm).toBeCloseTo((100 * 210) / w, 5);
  });

  it("draws a full page at very nearly A4 height", () => {
    const w = 1588;
    expect(pdfPageSlices(w, pageHeightFor(w)).at(0)!.heightMm).toBeCloseTo(297, 0);
  });

  it("returns nothing for an empty canvas rather than one blank page", () => {
    expect(pdfPageSlices(0, 0)).toEqual([]);
    expect(pdfPageSlices(1588, 0)).toEqual([]);
    expect(pdfPageSlices(0, 1000)).toEqual([]);
    expect(pdfPageSlices(-5, 1000)).toEqual([]);
  });
});

describe("where the built handout is kept", () => {
  it("is keyed by article and language, never by patient", () => {
    // The bucket is public, because Twilio has to fetch the file itself. That
    // is only safe while the file is the article and nothing else.
    expect(handoutStoragePath("a1b2", "kn")).toBe("a1b2/kn.pdf");
    expect(handoutStoragePath("a1b2", "en")).toBe("a1b2/en.pdf");
  });

  it("gives two languages of one article two different files", () => {
    expect(handoutStoragePath("a1b2", "kn")).not.toBe(handoutStoragePath("a1b2", "ml"));
  });
});
