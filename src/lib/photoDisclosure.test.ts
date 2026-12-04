import { describe, expect, it } from "vitest";
import { photoDisclosure, disclosedPhotoUrl, disclosedPair } from "./photoDisclosure";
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
    for (const area of ["other", "", "   ", "eyebrow", null, undefined, 7, {}]) {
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

  it("shows a cleared area as it is", () => {
    expect(disclosedPair("hand", B, null, A, null)).toEqual({ before: B, after: A });
  });

  it("shows a face only as the two masked copies", () => {
    expect(disclosedPair("face", B, BM, A, AM)).toEqual({ before: BM, after: AM });
  });

  it("withholds the pair when only the after has been masked", () => {
    // Half a comparison under a heading promising a before invites the reader
    // to imagine the missing half - and the card still has its thumbnail.
    expect(disclosedPair("face", B, null, A, AM)).toBeNull();
  });

  it("withholds the pair when only the before has been masked", () => {
    expect(disclosedPair("face", B, BM, A, null)).toBeNull();
  });

  it("never falls back to the originals for a face", () => {
    const pair = disclosedPair("face", B, null, A, null);
    expect(pair).toBeNull();
    expect(JSON.stringify(pair)).not.toContain("before.jpg");
  });

  it("withholds an intimate area even when both photographs exist", () => {
    for (const area of ["chest", "abdomen", "back", "underarm"]) {
      expect(disclosedPair(area, B, BM, A, AM), area).toBeNull();
    }
  });

  it("withholds an area nobody has classified", () => {
    for (const area of ["other", "", null, undefined, "elbow"]) {
      expect(disclosedPair(area, B, null, A, null), String(area)).toBeNull();
    }
  });

  it("refuses to caption one photograph as both halves", () => {
    // skin_progress pointing at the same row twice would otherwise be rendered
    // as a change the records do not show.
    expect(disclosedPair("hand", A, null, A, null)).toBeNull();
    expect(disclosedPair("face", B, AM, A, AM)).toBeNull();
  });

  it("withholds the pair when a photograph is missing entirely", () => {
    expect(disclosedPair("hand", null, null, A, null)).toBeNull();
    expect(disclosedPair("hand", B, null, null, null)).toBeNull();
    expect(disclosedPair("hand", "   ", null, A, null)).toBeNull();
  });
});
