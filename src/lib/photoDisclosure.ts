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
 *
 * ── The one way an unmasked face-area photograph is ever shown ──
 *
 * Most of this clinic's "face" photographs are close crops of a forehead or a
 * cheek with no eyes and no lips in frame. The detector answers "no face" on
 * them, quite correctly, so no derivative can ever be drawn and the rule above
 * withholds them for ever - which is how four of five patients on the showcase
 * came to have no photograph at all.
 *
 * `confirmedNoFace` is a clinician having looked at that photograph, full
 * size, and said there is nobody identifiable in it. Only then does the
 * original become showable. It is deliberately NOT inferred from the
 * detector's own "no_face": if the model ever misses a real face, a person has
 * to be the one who missed it too. The argument defaults to false, so every
 * caller that does not know about this keeps failing closed.
 */
export function disclosedPhotoUrl(
  areaKey: unknown,
  originalUrl: string | null | undefined,
  maskedUrl: string | null | undefined,
  confirmedNoFace = false,
): string | null {
  const original =
    typeof originalUrl === "string" && originalUrl.trim()
      ? originalUrl.trim()
      : null;
  const masked =
    typeof maskedUrl === "string" && maskedUrl.trim() ? maskedUrl.trim() : null;

  switch (photoDisclosure(areaKey)) {
    case "show":
      return original;
    case "mask":
      // The derivative first: where bars have been burned in, they are what
      // goes on screen even if somebody also confirmed the photograph.
      if (masked) return masked;
      // Otherwise the original ONLY on a clinician's word. Never on the
      // detector's, and never as a fallback for a mask that failed to draw.
      return confirmedNoFace === true ? original : null;
    case "withhold":
      // An abdomen is withheld because of what it is, not because of who can
      // be recognised in it, so confirming a face is absent changes nothing.
      return null;
  }
}

/** A before and an after that may both be shown, side by side. */
export interface DisclosedPair {
  before: string;
  after: string;
  /** Where to crop each one, in fractions of its own image. */
  beforeFrame: Box;
  afterFrame: Box;
}

/** A rectangle in fractions of an image, 0 to 1. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One half of a comparison, as the database knows it. */
export interface PhotoCandidate {
  /** The photograph as it was taken. */
  url: string | null | undefined;
  /** The copy with the eyes and mouth burned out, if one has been drawn. */
  maskedUrl?: string | null;
  /** A clinician has looked at it full size and says nobody is identifiable. */
  confirmedNoFace?: boolean;
  /**
   * Where the treated area sits, in fractions of the image.
   *
   * Required before the photograph is shown at all. A prospective patient
   * looking at a whole head cannot see what changed on one cheek, and the
   * clinic asked to show the treatment area rather than the person.
   */
  frame?: Box | null;
  /**
   * What the cover attempt said: masked, no_face, unsure, failed - or null
   * when nothing has looked at this photograph yet.
   *
   * Carried so a card can tell "still being prepared" from "the model looked
   * and found no face, somebody needs to decide". Those need opposite things
   * from a clinician: patience, and attention.
   */
  coverOutcome?: string | null;
  /** framed | not_found | failed, or null when nothing has looked yet. */
  frameOutcome?: string | null;
}

/** What a pair is waiting for, when it is not being shown. */
export type PairBlocker =
  "preparing" | "cover" | "unframeable" | "area" | "photo";

/**
 * The two photographs of a change, or nothing.
 *
 * A single "after" says a patient had a treatment; the pair is what actually
 * shows somebody what changed, which is the whole reason a prospective patient
 * is being shown anything at all.
 *
 * ALL OR NOTHING, deliberately. Half a comparison is worse than none: an
 * "after" on its own, under a heading that promises a before, invites the
 * reader to supply the missing half from imagination. So if either side is
 * withheld - or is a face that has neither been masked nor confirmed - this
 * returns null and the card falls back to the single thumbnail it has always
 * shown.
 *
 * It inherits every rule from disclosedPhotoUrl rather than restating any of
 * them, so a face still resolves only to a burned derivative or to a
 * clinician's say-so, and an unclassified area still resolves to silence.
 *
 * The two halves are objects rather than six positional arguments because
 * before and after now carry three fields each, and a caller that transposed
 * two of them would silently show the wrong photograph.
 */
export function disclosedPair(
  areaKey: unknown,
  before: PhotoCandidate,
  after: PhotoCandidate,
): DisclosedPair | null {
  const b = disclosedPhotoUrl(
    areaKey,
    before.url,
    before.maskedUrl,
    before.confirmedNoFace === true,
  );
  const a = disclosedPhotoUrl(
    areaKey,
    after.url,
    after.maskedUrl,
    after.confirmedNoFace === true,
  );
  if (!b || !a) return null;
  // One photograph captioned twice is not a comparison, and labelling it
  // "before" and "after" would be a claim the records do not support.
  if (b === a) return null;
  // Both halves framed, or neither is shown. An unframed half beside a framed
  // one is two different pictures, not a comparison.
  if (!before.frame || !after.frame) return null;
  return {
    before: b,
    after: a,
    beforeFrame: before.frame,
    afterFrame: after.frame,
  };
}

/**
 * Why a pair is not on screen, for a staff card to say out loud.
 *
 * Returns null when it IS on screen. Order matters: the first thing missing
 * is the thing to go and do, and a photograph that will never be shown at all
 * is worth saying before one that is merely waiting its turn.
 */
export function pairBlocker(
  areaKey: unknown,
  before: PhotoCandidate,
  after: PhotoCandidate,
): PairBlocker | null {
  if (disclosedPair(areaKey, before, after)) return null;
  // Nothing anybody does will show this one, so it is said first.
  if (photoDisclosure(areaKey) === "withhold") return "area";
  if (!before.url || !after.url) return "photo";

  const halves = [before, after];
  const covered = (c: PhotoCandidate) =>
    photoDisclosure(areaKey) !== "mask" ||
    !!c.maskedUrl ||
    c.confirmedNoFace === true;

  if (!covered(before) || !covered(after)) {
    // Only ask a clinician to look once the model has looked. Before that the
    // honest answer is "not yet", and telling somebody to go and check a
    // photograph nothing has read is sending them on an errand.
    return halves.every((c) => !!c.coverOutcome) ? "cover" : "preparing";
  }
  if (!before.frame || !after.frame) {
    // Same again: a frame that has not been attempted is a wait, a frame the
    // model could not place is a dead end worth naming.
    return halves.every((c) => !!c.frameOutcome) ? "unframeable" : "preparing";
  }
  return "photo";
}

/**
 * Whether a photograph about to be rendered needs the staff screen's blur.
 *
 * True in exactly one case: a staff screen, a face area, and a photograph
 * that is neither a burned derivative nor confirmed by a clinician. Anything
 * the clinic said is fine as it is - a palm, an arm, a scalp - renders sharp,
 * because blurring a hand tells a clinician nothing and makes the screen look
 * broken. A burned mask has already had its bars drawn in and a confirmed
 * photograph has already been looked at, so neither gains anything either.
 *
 * It lives here rather than in the panel so that "which pictures are touched
 * on account of a face" has one answer, like every other rule in this file.
 * Be clear what the blur is worth: a CSS filter over an image in a public
 * bucket. It is a courtesy on a staff-only screen, never anonymisation.
 */
export function staffBlur(
  areaKey: unknown,
  patientFacing: boolean,
  resolved: boolean,
): boolean {
  if (patientFacing) return false;
  if (photoDisclosure(areaKey) !== "mask") return false;
  return !resolved;
}
