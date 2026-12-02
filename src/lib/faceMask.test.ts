import { describe, expect, it } from "vitest";
import {
  parseFaceBoxes, maskRects, MASK_MIN_CONFIDENCE, type FaceBoxes,
} from "./faceMask";

/**
 * Where the bars go.
 *
 * A bar five per cent too high leaves an eye showing on a screen that was
 * turned towards a stranger, so the assertions that matter are the ones about
 * covering MORE than the model reported, and the ones about refusing a reply
 * that cannot be trusted.
 */

const good = {
  faceFound: true,
  confidence: 0.9,
  eyes: { x: 0.3, y: 0.3, w: 0.4, h: 0.08 },
  mouth: { x: 0.42, y: 0.62, w: 0.16, h: 0.07 },
};

describe("reading the model's reply", () => {
  it("accepts a reply that names both features and vouches for itself", () => {
    const boxes = parseFaceBoxes(good);
    expect(boxes).not.toBeNull();
    expect(boxes?.confidence).toBe(0.9);
    expect(boxes?.eyes.w).toBe(0.4);
  });

  it("refuses an explicit no-face", () => {
    // A clinical close-up of a cheek genuinely has no eyes in it. That is an
    // answer, not a failure.
    expect(parseFaceBoxes({ ...good, faceFound: false })).toBeNull();
  });

  it("refuses a hesitant answer", () => {
    // Being unsure where somebody's eyes are is not worth acting on when the
    // cost of being wrong is showing their face.
    expect(parseFaceBoxes({ ...good, confidence: MASK_MIN_CONFIDENCE - 0.01 })).toBeNull();
    expect(parseFaceBoxes({ ...good, confidence: MASK_MIN_CONFIDENCE })).not.toBeNull();
  });

  it("refuses a reply with no confidence at all", () => {
    // Number(undefined) is NaN and Number(null) is 0 - neither may pass as a
    // real score, the same trap readArea guards in skin-progress-run.
    expect(parseFaceBoxes({ ...good, confidence: undefined })).toBeNull();
    expect(parseFaceBoxes({ ...good, confidence: null })).toBeNull();
    expect(parseFaceBoxes({ ...good, confidence: "0.9" })).toBeNull();
    expect(parseFaceBoxes({ ...good, confidence: NaN })).toBeNull();
  });

  it("refuses half a mask", () => {
    // Covering the eyes and leaving the mouth is not what the clinic asked
    // for, and is not anonymous either.
    expect(parseFaceBoxes({ ...good, mouth: undefined })).toBeNull();
    expect(parseFaceBoxes({ ...good, eyes: undefined })).toBeNull();
  });

  it("refuses coordinates that are not fractions of the image", () => {
    // A model answering in pixels would place the bars nowhere near the face.
    expect(parseFaceBoxes({ ...good, eyes: { x: 120, y: 90, w: 200, h: 40 } })).toBeNull();
    expect(parseFaceBoxes({ ...good, eyes: { x: -0.1, y: 0.3, w: 0.4, h: 0.08 } })).toBeNull();
  });

  it("refuses a box that runs off the frame", () => {
    expect(parseFaceBoxes({ ...good, mouth: { x: 0.9, y: 0.6, w: 0.3, h: 0.07 } })).toBeNull();
  });

  it("refuses a box with no area", () => {
    expect(parseFaceBoxes({ ...good, eyes: { x: 0.3, y: 0.3, w: 0, h: 0.08 } })).toBeNull();
    expect(parseFaceBoxes({ ...good, mouth: { x: 0.3, y: 0.3, w: 0.2, h: 0 } })).toBeNull();
  });

  it("refuses anything that is not a reply", () => {
    for (const bad of [null, undefined, "ok", 7, [], { confidence: 0.9 }]) {
      expect(parseFaceBoxes(bad)).toBeNull();
    }
  });
});

describe("the rectangles that get filled", () => {
  const boxes = parseFaceBoxes(good) as FaceBoxes;

  it("covers more than the model reported", () => {
    // The whole point. The eye band must start left of, and end right of, what
    // came back, and the same above and below.
    const [eyes] = maskRects(boxes, 1000, 1000);
    expect(eyes.x).toBeLessThan(0.3 * 1000);
    expect(eyes.x + eyes.w).toBeGreaterThan(0.7 * 1000);
    expect(eyes.y).toBeLessThan(0.3 * 1000);
    expect(eyes.y + eyes.h).toBeGreaterThan(0.38 * 1000);
  });

  it("widens a narrow eye band around its centre, not from an edge", () => {
    // Two eyes reported as one tight box would otherwise leave an eye outside
    // a bar that slid sideways.
    const tight = parseFaceBoxes({ ...good, eyes: { x: 0.48, y: 0.3, w: 0.04, h: 0.03 } }) as FaceBoxes;
    const [eyes] = maskRects(tight, 1000, 1000);
    expect(eyes.w).toBeGreaterThanOrEqual(500);
    const centre = eyes.x + eyes.w / 2;
    expect(centre).toBeGreaterThan(450);
    expect(centre).toBeLessThan(550);
  });

  it("does not widen the mouth to the eye band's minimum", () => {
    // One feature, not a pair. A mouth bar spanning half the picture would
    // cover the result the patient came to see.
    const [, mouth] = maskRects(boxes, 1000, 1000);
    expect(mouth.w).toBeLessThan(500);
  });

  it("never escapes the image", () => {
    const edge = parseFaceBoxes({
      ...good,
      eyes: { x: 0, y: 0, w: 0.5, h: 0.1 },
      mouth: { x: 0.6, y: 0.9, w: 0.4, h: 0.1 },
    }) as FaceBoxes;
    for (const r of maskRects(edge, 800, 600)) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(800);
      expect(r.y + r.h).toBeLessThanOrEqual(600);
    }
  });

  it("returns both bars", () => {
    expect(maskRects(boxes, 1000, 1000)).toHaveLength(2);
  });

  it("returns nothing when there is nothing to draw on", () => {
    // A zero-width canvas would otherwise be handed rectangles it rejects.
    expect(maskRects(boxes, 0, 100)).toEqual([]);
    expect(maskRects(boxes, 100, 0)).toEqual([]);
    expect(maskRects(boxes, NaN, 100)).toEqual([]);
    expect(maskRects(boxes, -10, 100)).toEqual([]);
  });

  it("returns nothing for a refused reply", () => {
    expect(maskRects(null, 1000, 1000)).toEqual([]);
  });

  it("gives whole pixels, which is what fillRect wants", () => {
    for (const r of maskRects(boxes, 777, 513)) {
      expect(Number.isInteger(r.x)).toBe(true);
      expect(Number.isInteger(r.y)).toBe(true);
      expect(Number.isInteger(r.w)).toBe(true);
      expect(Number.isInteger(r.h)).toBe(true);
    }
  });
});
