/**
 * Where to put the bars, given what the model says it saw.
 *
 * The clinic asked for eyes and lips masked on the photographs a prospective
 * patient is shown. A vision model reports roughly where those are; this turns
 * that into rectangles, and it is deliberately generous about it.
 *
 * ── Why the bars are bigger than the features ──
 *
 * A model's coordinates are approximate, and the failure here is not cosmetic:
 * a bar five per cent too high leaves an eye visible on a screen that was
 * turned towards a stranger. So the eyes become ONE WIDE BAND rather than two
 * neat boxes - a band cannot slip between two eyes the way a pair of boxes can
 * - and every rectangle is padded well past what the model reported.
 *
 * Over-covering costs a little of the cheek - and the cheek is often the very
 * thing the photograph is of, which is why the padding was brought down once
 * the cover became a smudge rather than a slab of black. Under-covering still
 * costs a patient their anonymity, so the bands remain bigger than what the
 * model reported, just not by half an image.
 *
 * ── Why a reply can be refused ──
 *
 * Nothing here trusts the model's word that it found a face. The numbers have
 * to be real, inside the frame, and the right way round, and the confidence
 * has to clear a bar - the same "no vouch, no score" rule skin-progress-run
 * applies to improvement figures. A refused reply produces no mask, and a
 * photo with no mask is never shown.
 */

/** A box in normalised 0-1 coordinates, as the model reports it. */
export interface NormalisedBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FaceBoxes {
  eyes: NormalisedBox;
  mouth: NormalisedBox;
  confidence: number;
}

/** A rectangle in real image pixels, as the canvas wants it. */
export interface MaskRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Below this, no mask is written and the photograph stays withheld.
 *
 * Set high on purpose. A hesitant answer about where somebody's eyes are is
 * not worth acting on when the cost of being wrong is showing their face.
 */
export const MASK_MIN_CONFIDENCE = 0.6;

/**
 * How much of the feature's own size is added around it, each side.
 *
 * Was 0.45, which with the band width below covered close to half of a
 * head-on portrait - the clinic's words were "that much portion is not
 * needed". Still well past the model's own box, because its coordinates are
 * approximate and an eye half-covered is an eye.
 */
const PAD = 0.22;

/** The eye band is widened to at least this share of the image width. */
const MIN_EYE_BAND_WIDTH = 0.42;

const isFraction = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= 1;

function readBox(value: unknown): NormalisedBox | null {
  if (!value || typeof value !== "object") return null;
  const { x, y, w, h } = value as Record<string, unknown>;
  if (![x, y, w, h].every(isFraction)) return null;
  // A box with no area is not a box, and one running off the frame means the
  // model was not working in the coordinates it was asked for.
  if ((w as number) <= 0 || (h as number) <= 0) return null;
  if (
    (x as number) + (w as number) > 1.0001 ||
    (y as number) + (h as number) > 1.0001
  )
    return null;
  return { x: x as number, y: y as number, w: w as number, h: h as number };
}

/**
 * The model's JSON, or null when it cannot be trusted.
 *
 * Null covers every refusal: no face, a hesitant one, numbers in the wrong
 * range, a missing feature. The caller does not need to tell them apart to
 * know not to show the photograph.
 */
export function parseFaceBoxes(reply: unknown): FaceBoxes | null {
  if (!reply || typeof reply !== "object") return null;
  const r = reply as Record<string, unknown>;

  // An explicit "no face" is an answer, not a failure - a clinical close-up of
  // a cheek frequently has no eyes in it at all.
  if (r.faceFound === false) return null;

  const confidence = r.confidence;
  if (!isFraction(confidence) || confidence < MASK_MIN_CONFIDENCE) return null;

  const eyes = readBox(r.eyes);
  const mouth = readBox(r.mouth);
  // Both or nothing. A mask over the eyes alone still shows the mouth the
  // clinic asked to cover, and half a mask is not a mask.
  if (!eyes || !mouth) return null;

  return { eyes, mouth, confidence };
}

const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value));

/** One padded, clamped rectangle in pixels. */
function rect(
  box: NormalisedBox,
  width: number,
  height: number,
  minWidth: number,
): MaskRect {
  const padX = box.w * PAD;
  const padY = box.h * PAD;

  let x0 = (box.x - padX) * width;
  let x1 = (box.x + box.w + padX) * width;
  const y0 = clamp((box.y - padY) * height, 0, height);
  const y1 = clamp((box.y + box.h + padY) * height, 0, height);

  // Widen around the centre rather than from one edge, so a band stays over
  // the feature instead of sliding off it.
  const wanted = minWidth * width;
  if (x1 - x0 < wanted) {
    const centre = (x0 + x1) / 2;
    x0 = centre - wanted / 2;
    x1 = centre + wanted / 2;
  }

  const left = clamp(x0, 0, width);
  const right = clamp(x1, 0, width);
  return {
    x: Math.floor(left),
    y: Math.floor(y0),
    w: Math.ceil(right - left),
    h: Math.ceil(y1 - y0),
  };
}

/**
 * The rectangles to fill, in image pixels.
 *
 * Empty when there is nothing to draw on - a zero-width image would otherwise
 * produce rectangles the canvas rejects.
 */
export function maskRects(
  boxes: FaceBoxes | null,
  width: number,
  height: number,
): MaskRect[] {
  if (!boxes) return [];

  // No guard for a zero, negative or NaN size: every one of those produces a
  // rectangle of zero or NaN width, and the filter at the end already drops
  // it. A guard here read as careful and was dead code - mutation testing
  // caught it changing nothing.
  return [
    rect(boxes.eyes, width, height, MIN_EYE_BAND_WIDTH),
    // The mouth is one feature, not a pair, so it needs no minimum width - only
    // the same generous padding.
    rect(boxes.mouth, width, height, 0),
  ].filter((r) => r.w > 0 && r.h > 0);
}

/**
 * Below this, the model's framing of the treatment area is not acted on.
 *
 * Lower than MASK_MIN_CONFIDENCE on purpose: the cost of a loose frame is a
 * patient seeing more of a photograph than the clinic meant to show, which is
 * a disappointment. The cost of a loose mask is somebody being recognised.
 * Those are not the same stake and should not share a threshold.
 */
export const FRAME_MIN_CONFIDENCE = 0.45;

/** The smallest box worth cropping to, as a share of each side. */
const MIN_FRAME_SIDE = 0.08;

/**
 * The treatment area's box, or null when it cannot be trusted.
 *
 * Null covers every refusal: the model could not see the named area, was
 * hesitant, returned numbers out of range, or framed something so small that
 * cropping to it would show a patient a few pixels of skin. A photograph with
 * no frame is not shown at all - see disclosedPair - so null is safe.
 */
export function parseAreaBox(
  reply: unknown,
): { box: NormalisedBox; confidence: number } | null {
  if (!reply || typeof reply !== "object") return null;
  const r = reply as Record<string, unknown>;

  // An explicit "not in this photograph" is an answer, not a failure.
  if (r["areaFound"] === false) return null;

  const confidence = r["areaConfidence"];
  if (!isFraction(confidence) || confidence < FRAME_MIN_CONFIDENCE) return null;

  const box = readBox(r["treatmentArea"]);
  if (!box) return null;
  // A sliver is not a frame. The model is told not to return one; this is the
  // check that it did not anyway.
  if (box.w < MIN_FRAME_SIDE || box.h < MIN_FRAME_SIDE) return null;

  return { box, confidence };
}

/** The CSS that crops an image to a normalised box without distorting it. */
export interface FrameStyle {
  /** For the wrapper, which must take the crop's own shape. */
  aspectRatio: number;
  /** For the image inside it, as percentages. */
  width: string;
  height: string;
  left: string;
  top: string;
}

/**
 * Where to put the image inside its wrapper so that only `box` shows.
 *
 * The arithmetic, stated once: if the wrapper is as wide as the box, then the
 * whole image is 1/box.w times that, and it has to slide left by the part of
 * itself that sits before the box. Same again vertically. The wrapper takes
 * the box's real-pixel shape - which needs the image's natural size, hence
 * the two arguments - so nothing is stretched.
 *
 * Returns null for a box that is the whole image, because then there is
 * nothing to crop and the plain object-cover path is better.
 */
export function frameStyle(
  box: NormalisedBox | null,
  naturalWidth: number,
  naturalHeight: number,
): FrameStyle | null {
  if (!box || box.w <= 0 || box.h <= 0) return null;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return null;
  if (box.w >= 0.999 && box.h >= 0.999) return null;
  return {
    aspectRatio: (box.w * naturalWidth) / (box.h * naturalHeight),
    width: `${(100 / box.w).toFixed(4)}%`,
    height: `${(100 / box.h).toFixed(4)}%`,
    left: `${((-100 * box.x) / box.w).toFixed(4)}%`,
    top: `${((-100 * box.y) / box.h).toFixed(4)}%`,
  };
}
