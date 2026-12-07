import { describe, expect, it } from "vitest";
import {
  parseFaceBoxes,
  maskRects,
  parseAreaBox,
  frameStyle,
  MASK_MIN_CONFIDENCE,
  FRAME_MIN_CONFIDENCE,
  type FaceBoxes,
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
    expect(
      parseFaceBoxes({ ...good, confidence: MASK_MIN_CONFIDENCE - 0.01 }),
    ).toBeNull();
    expect(
      parseFaceBoxes({ ...good, confidence: MASK_MIN_CONFIDENCE }),
    ).not.toBeNull();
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
    expect(
      parseFaceBoxes({ ...good, eyes: { x: 120, y: 90, w: 200, h: 40 } }),
    ).toBeNull();
    expect(
      parseFaceBoxes({ ...good, eyes: { x: -0.1, y: 0.3, w: 0.4, h: 0.08 } }),
    ).toBeNull();
  });

  it("refuses a box that runs off the frame", () => {
    expect(
      parseFaceBoxes({ ...good, mouth: { x: 0.9, y: 0.6, w: 0.3, h: 0.07 } }),
    ).toBeNull();
  });

  it("refuses a box with no area", () => {
    expect(
      parseFaceBoxes({ ...good, eyes: { x: 0.3, y: 0.3, w: 0, h: 0.08 } }),
    ).toBeNull();
    expect(
      parseFaceBoxes({ ...good, mouth: { x: 0.3, y: 0.3, w: 0.2, h: 0 } }),
    ).toBeNull();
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
    const tight = parseFaceBoxes({
      ...good,
      eyes: { x: 0.48, y: 0.3, w: 0.04, h: 0.03 },
    }) as FaceBoxes;
    const [eyes] = maskRects(tight, 1000, 1000);
    // MIN_EYE_BAND_WIDTH, which came down from 0.55 to 0.42 when the cover
    // became a smudge rather than a slab of black. Still wide enough that it
    // cannot slip between two eyes, which is the whole reason for a band.
    expect(eyes.w).toBeGreaterThanOrEqual(420);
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

/**
 * Framing the treated area.
 *
 * The records name the area in words and never in coordinates, so the model
 * is asked where it is. Every refusal here ends the same way: no frame, and
 * disclosedPair then shows nothing - which is the clinic's own choice, that a
 * pair is hidden until it can be shown framed on the thing that was treated.
 */
describe("the treatment area box", () => {
  const good = {
    areaFound: true,
    areaConfidence: 0.8,
    treatmentArea: { x: 0.2, y: 0.1, w: 0.4, h: 0.5 },
  };

  it("takes a box the model is sure of", () => {
    expect(parseAreaBox(good)).toEqual({
      box: { x: 0.2, y: 0.1, w: 0.4, h: 0.5 },
      confidence: 0.8,
    });
  });

  it("takes no for an answer", () => {
    // A left-cheek photograph that does not show the left cheek. Guessing
    // would crop a patient's evidence to the wrong part of their face.
    expect(parseAreaBox({ ...good, areaFound: false })).toBeNull();
  });

  it("refuses a hesitant one", () => {
    expect(
      parseAreaBox({ ...good, areaConfidence: FRAME_MIN_CONFIDENCE - 0.01 }),
    ).toBeNull();
    expect(
      parseAreaBox({ ...good, areaConfidence: FRAME_MIN_CONFIDENCE }),
    ).not.toBeNull();
  });

  it("is less strict than the cover, and deliberately so", () => {
    // A loose frame disappoints. A loose cover exposes somebody. Those are
    // not the same stake and must not share a threshold.
    expect(FRAME_MIN_CONFIDENCE).toBeLessThan(MASK_MIN_CONFIDENCE);
  });

  it("refuses a sliver", () => {
    // Cropping to a few pixels of skin shows a patient nothing at all.
    expect(
      parseAreaBox({
        ...good,
        treatmentArea: { x: 0.5, y: 0.5, w: 0.02, h: 0.4 },
      }),
    ).toBeNull();
    expect(
      parseAreaBox({
        ...good,
        treatmentArea: { x: 0.5, y: 0.5, w: 0.4, h: 0.02 },
      }),
    ).toBeNull();
  });

  it("refuses numbers that are not fractions of an image", () => {
    for (const area of [
      { x: 20, y: 10, w: 40, h: 50 },
      { x: 0.8, y: 0.1, w: 0.5, h: 0.2 },
      { x: 0.1, y: 0.1, w: -0.4, h: 0.4 },
      null,
      "middle",
    ]) {
      expect(
        parseAreaBox({ ...good, treatmentArea: area }),
        JSON.stringify(area),
      ).toBeNull();
    }
  });

  it("refuses a reply that is not a reply", () => {
    for (const reply of [null, undefined, "yes", 7, {}]) {
      expect(parseAreaBox(reply), String(reply)).toBeNull();
    }
  });
});

describe("placing a cropped image", () => {
  const box = { x: 0.25, y: 0.5, w: 0.5, h: 0.25 };

  it("scales the image up by the inverse of the box", () => {
    // Half as wide a box means twice as wide an image behind the window.
    const style = frameStyle(box, 1000, 1000)!;
    expect(style.width).toBe("200.0000%");
    expect(style.height).toBe("400.0000%");
  });

  it("slides it by the part of itself that sits before the box", () => {
    const style = frameStyle(box, 1000, 1000)!;
    expect(style.left).toBe("-50.0000%");
    expect(style.top).toBe("-200.0000%");
  });

  it("gives the wrapper the crop's real shape, so nothing is stretched", () => {
    // 0.5 x 1000 wide by 0.25 x 1000 tall is 2:1, whatever the box's own
    // numbers look like. Get this wrong and every patient is squashed.
    expect(frameStyle(box, 1000, 1000)!.aspectRatio).toBeCloseTo(2);
    // A portrait photograph of the same box is a different shape again.
    expect(frameStyle(box, 1000, 2000)!.aspectRatio).toBeCloseTo(1);
  });

  it("declines when there is nothing to crop to", () => {
    expect(frameStyle(null, 1000, 1000)).toBeNull();
    expect(frameStyle({ x: 0, y: 0, w: 1, h: 1 }, 1000, 1000)).toBeNull();
    expect(frameStyle(box, 0, 1000)).toBeNull();
    expect(frameStyle(box, 1000, 0)).toBeNull();
  });
});
