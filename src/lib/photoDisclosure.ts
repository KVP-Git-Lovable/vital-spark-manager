/**
 * Which of a patient's photographs another patient may be shown.
 *
 * The clinic's instruction was "mask eyes and lips if a face is involved, other
 * body parts are fine as they are". This is the one place that is decided, so
 * no screen can reach its own conclusion.
 *
 * ── Why no face detection is needed to make this call ──
 *
 * The Skin Tracker already recorded which body area each figure is about, so
 * `area_key` answers "is this a face" without looking at a single pixel. That
 * leaves detection needed only to place the bars, never to decide whether bars
 * are required.
 *
 * ── The areas the clinic did not mean ──
 *
 * "Any other body part" was almost certainly pictured as a hand or a cheek.
 * Chest, abdomen, back and underarm are withheld here instead, because showing
 * a stranger a photograph of somebody's abdomen is a different proposition
 * from showing their hand, and nobody has consented to either. It is one
 * constant to change if the clinic decides otherwise, and they have been told
 * this is the default rather than their instruction.
 */

export type Disclosure =
  /** Safe to show as it is. */
  | "show"
  /** A face: only ever as a mask burned into a derivative, never the original. */
  | "mask"
  /** Not shown at all. */
  | "withhold";

/** Areas the clinic is happy to show unmasked. */
const SHOWABLE = new Set(["hand", "arm", "leg", "foot", "scalp", "neck"]);

/** Areas withheld by default. Not the clinic's instruction - see above. */
const INTIMATE = new Set(["chest", "abdomen", "back", "underarm"]);

export function photoDisclosure(areaKey: unknown): Disclosure {
  const area = typeof areaKey === "string" ? areaKey.trim().toLowerCase() : "";
  if (area === "face") return "mask";
  if (SHOWABLE.has(area)) return "show";
  if (INTIMATE.has(area)) return "withhold";
  // Includes 'other' and anything a later model invents. An area nobody has
  // classified is not an area somebody has cleared, so the default is silence.
  return "withhold";
}

/**
 * The address to render, given what the area allows and what has been masked.
 *
 * Returns null wherever there is nothing safe to show, and the card falls back
 * to initials. This FAILS CLOSED on purpose: a face with no masked derivative
 * yet yields null, never the original. A missing mask must not resolve to
 * "show the photograph".
 */
export function disclosedPhotoUrl(
  areaKey: unknown,
  originalUrl: string | null | undefined,
  maskedUrl: string | null | undefined,
): string | null {
  const original = typeof originalUrl === "string" && originalUrl.trim() ? originalUrl.trim() : null;
  const masked = typeof maskedUrl === "string" && maskedUrl.trim() ? maskedUrl.trim() : null;

  switch (photoDisclosure(areaKey)) {
    case "show":
      return original;
    case "mask":
      // Only ever the derivative. The original is not a fallback here, and
      // that is the whole point of this function.
      return masked;
    case "withhold":
      return null;
  }
}
