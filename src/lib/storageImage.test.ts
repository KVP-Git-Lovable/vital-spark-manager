import { describe, expect, it } from "vitest";
import { CARD_PHOTO_BOX, MARK_PHOTO_BOX, resizedPhotoUrl } from "./storageImage";

const BASE = "https://example.supabase.co/storage/v1";
const PHOTO = `${BASE}/object/public/patient-photos/abc/1791964301708_4_cu9hi5.jpeg`;

describe("resizedPhotoUrl", () => {
  it("asks storage for a small copy of a public photograph", () => {
    const url = new URL(resizedPhotoUrl(PHOTO, 1024));
    expect(url.pathname).toBe("/storage/v1/render/image/public/patient-photos/abc/1791964301708_4_cu9hi5.jpeg");
    expect(url.searchParams.get("width")).toBe("1024");
  });

  it("always sends a height and contain with the width, or the copy comes back squashed", () => {
    // Measured on this project: width alone returned 640x4032 for a 3024x4032
    // photograph, and a squashed copy crops to the wrong part of the body.
    const url = new URL(resizedPhotoUrl(PHOTO, 640));
    expect(url.searchParams.get("height")).toBe("640");
    expect(url.searchParams.get("resize")).toBe("contain");
  });

  it("handles a masked copy the same way, since it lives in the same bucket", () => {
    const masked = `${BASE}/object/public/patient-photos/masked/p1-mosaic-blur-1.jpg`;
    expect(resizedPhotoUrl(masked, 1024)).toContain("/render/image/public/patient-photos/masked/p1-mosaic-blur-1.jpg?");
  });

  it("keeps whatever was already on the address", () => {
    const url = new URL(resizedPhotoUrl(`${PHOTO}?t=123`, 1024));
    expect(url.searchParams.get("t")).toBe("123");
    expect(url.searchParams.get("width")).toBe("1024");
  });

  it("leaves a signed link alone, because its signature covers the address", () => {
    const signed = `${BASE}/object/sign/patient-photos/abc/x.jpg?token=secret`;
    expect(resizedPhotoUrl(signed, 1024)).toBe(signed);
  });

  it("leaves anything that is not a public storage photograph alone", () => {
    for (const other of [
      "https://img.youtube.com/vi/abc/hqdefault.jpg",
      "data:image/png;base64,AAAA",
      "blob:https://example.test/1234",
      "/local/picture.jpg",
      "not an address",
      `${BASE}/object/public/patient-photos`,
    ]) {
      expect(resizedPhotoUrl(other, 1024)).toBe(other);
    }
  });

  it("does not ask twice for a copy that is already a copy", () => {
    const once = resizedPhotoUrl(PHOTO, 1024);
    expect(resizedPhotoUrl(once, 1024)).toBe(once);
  });

  it("hands back nothing when given nothing", () => {
    expect(resizedPhotoUrl(null, 1024)).toBeNull();
    expect(resizedPhotoUrl(undefined, 1024)).toBeNull();
    expect(resizedPhotoUrl("", 1024)).toBeNull();
  });

  it("refuses a size that makes no sense rather than sending it", () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(resizedPhotoUrl(PHOTO, bad)).toBe(PHOTO);
    }
    expect(new URL(resizedPhotoUrl(PHOTO, 199.6)).searchParams.get("width")).toBe("200");
  });

  it("gives the card enough to zoom in on, and the mark only what a thumbnail needs", () => {
    expect(CARD_PHOTO_BOX).toBeGreaterThanOrEqual(800);
    expect(MARK_PHOTO_BOX).toBeLessThan(CARD_PHOTO_BOX);
  });
});
