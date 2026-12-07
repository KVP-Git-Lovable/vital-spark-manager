import { describe, expect, it } from "vitest";
import {
  photoDisclosure,
  disclosedPhotoUrl,
  disclosedPair,
  pairBlocker,
  staffBlur,
} from "./photoDisclosure";
import { maskedName } from "./maskedName";

/**
 * What another patient may be shown.
 *
 * Every assertion here is a refusal, because this module is the only thing
 * standing between a prospective patient and somebody else's clinical
 * photograph. The one that matters most is the last: a face with no mask
 * yields NOTHING, not the original.
 */

const ORIGINAL = "https://cdn.test/original.jpg";
const MASKED = "https://cdn.test/masked.jpg";

describe("which areas may be shown", () => {
  it("masks a face", () => {
    expect(photoDisclosure("face")).toBe("mask");
  });

  it("shows the body parts the clinic cleared", () => {
    for (const area of ["hand", "arm", "leg", "foot", "scalp", "neck"]) {
      expect(photoDisclosure(area)).toBe("show");
    }
  });

  it("withholds the ones the clinic did not mean", () => {
    // "Any other body part is fine" was pictured as a hand or a cheek. A
    // stranger being shown somebody's abdomen is a different proposition.
    for (const area of ["chest", "abdomen", "back", "underarm"]) {
      expect(photoDisclosure(area)).toBe("withhold");
    }
  });

  it("withholds an area nobody has classified", () => {
    // 'other' is a real area_key in this database, and a later model may
    // invent more. Unclassified is not cleared.
    for (const area of [
      "other",
      "",
      "   ",
      "eyebrow",
      null,
      undefined,
      7,
      {},
    ]) {
      expect(photoDisclosure(area)).toBe("withhold");
    }
  });

  it("does not care how the area was capitalised", () => {
    expect(photoDisclosure(" FACE ")).toBe("mask");
    expect(photoDisclosure("Hand")).toBe("show");
  });
});

describe("which address is rendered", () => {
  it("gives the original for a cleared body part", () => {
    expect(disclosedPhotoUrl("hand", ORIGINAL, null)).toBe(ORIGINAL);
  });

  it("gives ONLY the mask for a face, never the original", () => {
    // The entire point of this function. A face resolves to the derivative or
    // to nothing - the original is not a fallback.
    expect(disclosedPhotoUrl("face", ORIGINAL, MASKED)).toBe(MASKED);
    expect(disclosedPhotoUrl("face", ORIGINAL, null)).toBeNull();
    expect(disclosedPhotoUrl("face", ORIGINAL, "   ")).toBeNull();
  });

  it("shows a face once its mask has been burned", () => {
    // The whole reason the masking exists: this is what turns a withheld face
    // into a shown one, and nothing else does.
    expect(disclosedPhotoUrl("face", ORIGINAL, MASKED)).toBe(MASKED);
    expect(disclosedPhotoUrl("face", null, MASKED)).toBe(MASKED);
  });

  it("gives nothing for a withheld area even when a mask exists", () => {
    // Masking an abdomen does not make it something to show a visitor.
    expect(disclosedPhotoUrl("abdomen", ORIGINAL, MASKED)).toBeNull();
    expect(disclosedPhotoUrl("other", ORIGINAL, MASKED)).toBeNull();
  });

  it("gives nothing when there is no photograph at all", () => {
    expect(disclosedPhotoUrl("hand", null, null)).toBeNull();
    expect(disclosedPhotoUrl("hand", "  ", null)).toBeNull();
  });
});

describe("shortening the name", () => {
  it("keeps two letters and fixed stars", () => {
    expect(maskedName("Harshitha Shetty")).toBe("Ha****");
    expect(maskedName("Advaith Narayan")).toBe("Ad****");
  });

  it("drops the surname rather than initialling it", () => {
    // In Mangalore a surname maps to a small community - Shetty, Kamath, Pai -
    // so "Ha**** S." would give away more than it hides.
    expect(maskedName("Harshitha Shetty")).not.toMatch(/S/);
  });

  it("does not leak the real length", () => {
    // A padded mask would hand a reader the name's length for free, and "Ka"
    // plus twelve characters is a much smaller set of people than "Ka".
    expect(maskedName("Kavitha")).toBe(maskedName("Ka"));
    // A long FIRST name - the surname is already gone, so it has to be the
    // first word that is long for this to prove anything.
    expect(maskedName("Harshithaaaaaaaaaa Shetty")).toHaveLength(6);
    expect(maskedName("Harshithaaaaaaaaaa Shetty")).toBe(maskedName("Ha"));
  });

  it("copes with a one-letter name", () => {
    expect(maskedName("A")).toBe("A****");
  });

  it("does not let a short first name drag the surname in", () => {
    // With only two letters kept, a long first name hides the surname by
    // accident. A one-letter first name is the case that actually proves the
    // surname is dropped rather than simply running out of room.
    expect(maskedName("A Shetty")).toBe("A****");
    expect(maskedName("K P Kamath")).toBe("K****");
  });

  it("does not cut a letter in half", () => {
    expect(maskedName("ಕವಿತಾ")).toBe("ಕವ****");
    expect(maskedName("अनीता शर्मा")).toBe("अन****");

    // The two above do NOT prove it: Kannada and Devanagari letters are single
    // UTF-16 units, so slicing the string gives the same answer. Only a
    // surrogate pair tells the two apart - and names do arrive pasted from
    // WhatsApp. Slicing this would emit half a character.
    expect(maskedName("🌸Priya")).toBe("🌸P****");
  });

  it("gives stars rather than a crash when there is no name", () => {
    for (const bad of ["", "   ", null, undefined, 42, {}]) {
      expect(maskedName(bad)).toBe("****");
    }
  });
});

/**
 * The before/after pair shown to a prospective patient.
 *
 * A single "after" says somebody had a treatment. The pair is what shows them
 * what changed - and it is also twice the chance of putting an unmasked face
 * on screen, so the rules have to hold for both halves at once.
 */
describe("the pair a prospective patient is shown", () => {
  const B = "https://x/before.jpg";
  const BM = "https://x/masked/before.jpg";
  const A = "https://x/after.jpg";
  const AM = "https://x/masked/after.jpg";
  /** Every photograph the showcase shows is framed on the treated area. */
  const FRAME = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
  /** Shorthand: a half with nothing but the original, framed. */
  const raw = (url: string | null) => ({ url, frame: FRAME });

  it("shows a cleared area as it is", () => {
    expect(disclosedPair("hand", raw(B), raw(A))).toEqual({
      before: B,
      after: A,
      beforeFrame: FRAME,
      afterFrame: FRAME,
    });
  });

  it("shows a face only as the two masked copies", () => {
    expect(
      disclosedPair(
        "face",
        { url: B, maskedUrl: BM, frame: FRAME },
        { url: A, maskedUrl: AM, frame: FRAME },
      ),
    ).toEqual({ before: BM, after: AM, beforeFrame: FRAME, afterFrame: FRAME });
  });

  it("withholds the pair when only the after has been masked", () => {
    // Half a comparison under a heading promising a before invites the reader
    // to imagine the missing half - and the card still has its thumbnail.
    expect(
      disclosedPair("face", raw(B), { url: A, maskedUrl: AM, frame: FRAME }),
    ).toBeNull();
  });

  it("withholds the pair when only the before has been masked", () => {
    expect(
      disclosedPair("face", { url: B, maskedUrl: BM, frame: FRAME }, raw(A)),
    ).toBeNull();
  });

  it("never falls back to the originals for a face", () => {
    const pair = disclosedPair("face", raw(B), raw(A));
    expect(pair).toBeNull();
    expect(JSON.stringify(pair)).not.toContain("before.jpg");
  });

  it("withholds an intimate area even when both photographs exist", () => {
    for (const area of ["chest", "abdomen", "back", "underarm"]) {
      expect(
        disclosedPair(
          area,
          { url: B, maskedUrl: BM, frame: FRAME },
          { url: A, maskedUrl: AM, frame: FRAME },
        ),
        area,
      ).toBeNull();
    }
  });

  it("withholds an area nobody has classified", () => {
    for (const area of ["other", "", null, undefined, "elbow"]) {
      expect(disclosedPair(area, raw(B), raw(A)), String(area)).toBeNull();
    }
  });

  it("refuses to caption one photograph as both halves", () => {
    // skin_progress pointing at the same row twice would otherwise be rendered
    // as a change the records do not show.
    expect(disclosedPair("hand", raw(A), raw(A))).toBeNull();
    expect(
      disclosedPair(
        "face",
        { url: B, maskedUrl: AM, frame: FRAME },
        { url: A, maskedUrl: AM, frame: FRAME },
      ),
    ).toBeNull();
  });

  it("withholds the pair when a photograph is missing entirely", () => {
    expect(disclosedPair("hand", raw(null), raw(A))).toBeNull();
    expect(disclosedPair("hand", raw(B), raw(null))).toBeNull();
    expect(disclosedPair("hand", raw("   "), raw(A))).toBeNull();
  });
});

/**
 * The clinician's override.
 *
 * Most of this clinic's "face" photographs are close crops of a forehead or a
 * cheek with nothing identifiable in them, so the detector answers "no face"
 * and no mask can ever be drawn. These assertions are what lets such a
 * photograph be shown at all - and, just as importantly, what still refuses
 * every photograph nobody has looked at.
 */
describe("a clinician confirming there is no face", () => {
  const B = "https://x/before.jpg";
  const A = "https://x/after.jpg";
  const AM = "https://x/masked/after.jpg";
  const FRAME = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
  const ok = (url: string) => ({ url, confirmedNoFace: true, frame: FRAME });

  it("shows a confirmed face-area photograph as it is", () => {
    expect(disclosedPhotoUrl("face", A, null, true)).toBe(A);
  });

  it("still shows nothing until somebody has confirmed it", () => {
    // The detector saying "no face" is not this. A person has to say it.
    expect(disclosedPhotoUrl("face", A, null)).toBeNull();
    expect(disclosedPhotoUrl("face", A, null, false)).toBeNull();
  });

  it("prefers the burned mask over the original even once confirmed", () => {
    expect(disclosedPhotoUrl("face", A, AM, true)).toBe(AM);
  });

  it("confirms nothing into existence", () => {
    expect(disclosedPhotoUrl("face", null, null, true)).toBeNull();
    expect(disclosedPhotoUrl("face", "   ", null, true)).toBeNull();
  });

  it("does not release a withheld area, whoever confirmed it", () => {
    // An abdomen is withheld for what it is, not for who is recognisable.
    for (const area of ["chest", "abdomen", "back", "underarm", "other", ""]) {
      expect(disclosedPhotoUrl(area, A, null, true), area).toBeNull();
    }
  });

  it("needs BOTH halves confirmed before it shows a pair", () => {
    expect(disclosedPair("face", ok(B), ok(A))).toEqual({
      before: B,
      after: A,
      beforeFrame: FRAME,
      afterFrame: FRAME,
    });
    expect(disclosedPair("face", { url: B, frame: FRAME }, ok(A))).toBeNull();
    expect(disclosedPair("face", ok(B), { url: A, frame: FRAME })).toBeNull();
  });

  it("lets one confirmed half pair with one masked half", () => {
    // Kavitha's case exactly: the model masked one photograph and found no
    // face in the other. Each half obeys its own rule and the pair stands.
    expect(
      disclosedPair("face", ok(B), { url: A, maskedUrl: AM, frame: FRAME }),
    ).toEqual({ before: B, after: AM, beforeFrame: FRAME, afterFrame: FRAME });
  });

  it("changes nothing for an area that was always showable", () => {
    expect(disclosedPhotoUrl("hand", A, null, true)).toBe(A);
    expect(disclosedPhotoUrl("hand", A, null, false)).toBe(A);
  });
});

/**
 * The blur on the staff panel.
 *
 * It used to be "every photograph on this screen", which blurred a palm as
 * hard as a face. The clinic's rule was always about faces, and a clinician
 * being asked to judge a picture cannot judge a blurred one.
 */
describe("the blur on the staff screen", () => {
  it("never blurs anything on the patient-facing view", () => {
    // Nothing reaches that view unless it is already cleared, masked or
    // confirmed, so a blur there would only be theatre.
    for (const area of ["face", "hand", "abdomen", "other"]) {
      expect(staffBlur(area, true, false), area).toBe(false);
    }
  });

  it("leaves a palm, an arm and a scalp sharp", () => {
    for (const area of ["hand", "arm", "leg", "foot", "scalp", "neck"]) {
      expect(staffBlur(area, false, false), area).toBe(false);
    }
  });

  it("blurs a face nobody has masked or confirmed", () => {
    expect(staffBlur("face", false, false)).toBe(true);
  });

  it("stops blurring a face once it is masked or confirmed", () => {
    // The bars are burned into the pixels, or a clinician has already looked.
    expect(staffBlur("face", false, true)).toBe(false);
  });

  it("is settled per photograph, so a masked half pairs with a confirmed one", () => {
    // Caught in the browser, not here: a pair of one masked and one confirmed
    // photograph was being treated as unsettled and blurred, because the
    // question was asked of the pair instead of each half. This is the rule
    // the card applies - each half settles itself, then both must be settled.
    const settled = (c: {
      maskedUrl?: string | null;
      confirmedNoFace?: boolean;
    }) => !!c.maskedUrl || c.confirmedNoFace === true;
    const masked = { maskedUrl: "https://x/m.jpg" };
    const confirmed = { confirmedNoFace: true };
    const neither = {};
    expect(
      staffBlur("face", false, settled(masked) && settled(confirmed)),
    ).toBe(false);
    expect(staffBlur("face", false, settled(masked) && settled(neither))).toBe(
      true,
    );
    expect(
      staffBlur("face", false, settled(confirmed) && settled(neither)),
    ).toBe(true);
  });
});

/**
 * Framing on the treated area.
 *
 * The clinic's goal, in their words: "our main goal is to only show the
 * treatment areas so that patients can have a clear cut picture of
 * improvement". A whole head with a 70% figure under it does not show anybody
 * what changed on one cheek, so an unframed photograph is not shown at all.
 */
describe("framing a pair on the treated area", () => {
  const B = "https://x/before.jpg";
  const A = "https://x/after.jpg";
  const F = { x: 0.2, y: 0.1, w: 0.4, h: 0.5 };
  const G = { x: 0.3, y: 0.2, w: 0.3, h: 0.4 };

  it("hands back each half's own frame, not one for both", () => {
    // Before and after are different photographs, framed differently.
    expect(
      disclosedPair("hand", { url: B, frame: F }, { url: A, frame: G }),
    ).toEqual({ before: B, after: A, beforeFrame: F, afterFrame: G });
  });

  it("shows nothing until BOTH halves are framed", () => {
    expect(disclosedPair("hand", { url: B }, { url: A, frame: G })).toBeNull();
    expect(disclosedPair("hand", { url: B, frame: F }, { url: A })).toBeNull();
    expect(
      disclosedPair("hand", { url: B, frame: null }, { url: A, frame: G }),
    ).toBeNull();
  });

  it("does not let a frame unlock a photograph the rules withhold", () => {
    // Framing says WHERE to look, never WHETHER to look. An abdomen stays
    // withheld and a face with no cover stays withheld, frame or no frame.
    expect(
      disclosedPair("abdomen", { url: B, frame: F }, { url: A, frame: G }),
    ).toBeNull();
    expect(
      disclosedPair("face", { url: B, frame: F }, { url: A, frame: G }),
    ).toBeNull();
  });
});

/**
 * What a staff card says when it has no comparison to show.
 *
 * An empty card with no explanation is what sent the clinic back to ask why
 * four patients had no photographs. The answer should be on the card.
 */
describe("why a pair is not on screen", () => {
  const B = "https://x/before.jpg";
  const A = "https://x/after.jpg";
  const F = { x: 0.2, y: 0.1, w: 0.4, h: 0.5 };
  /** A half nothing has looked at yet. */
  const fresh = (url: string | null) => ({ url });
  /** A half the model has answered on: no face, and no area it could place. */
  const answered = (url: string) => ({
    url,
    coverOutcome: "no_face",
    frameOutcome: "not_found",
  });

  it("says nothing at all when the pair IS on screen", () => {
    expect(
      pairBlocker("hand", { url: B, frame: F }, { url: A, frame: F }),
    ).toBeNull();
  });

  it("says it is still being prepared before anything has looked", () => {
    // The commonest case by far, and the one that used to read as an
    // instruction to go and check photographs nothing had read yet.
    expect(pairBlocker("hand", fresh(B), fresh(A))).toBe("preparing");
    expect(pairBlocker("face", fresh(B), fresh(A))).toBe("preparing");
  });

  it("asks for a clinician only once the model has answered", () => {
    expect(pairBlocker("face", answered(B), answered(A))).toBe("cover");
    // One half answered is not both: nobody is asked to decide half a pair.
    expect(pairBlocker("face", answered(B), fresh(A))).toBe("preparing");
  });

  it("names a dead end when the area could not be placed", () => {
    const cleared = (url: string) => ({
      url,
      coverOutcome: "masked",
      frameOutcome: "not_found",
    });
    expect(pairBlocker("hand", { ...cleared(B) }, { ...cleared(A) })).toBe(
      "unframeable",
    );
  });

  it("names the area when it will never be shown however much is done", () => {
    expect(
      pairBlocker("abdomen", { url: B, frame: F }, { url: A, frame: F }),
    ).toBe("area");
    expect(
      pairBlocker("other", { url: B, frame: F }, { url: A, frame: F }),
    ).toBe("area");
  });

  it("names the photograph when there was never a pair to show", () => {
    expect(pairBlocker("hand", { url: null }, { url: A, frame: F })).toBe(
      "photo",
    );
  });
});
