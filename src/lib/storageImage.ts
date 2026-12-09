/**
 * A photograph at the size it is shown, not the size it was taken.
 *
 * The before-and-after cards draw a picture a couple of hundred pixels wide.
 * They were fetching the camera original for it - two megabytes and twelve
 * megapixels apiece, ten to a panel - and on the clinic's connection the
 * screen sat empty while they arrived. Storage will hand back a small copy if
 * asked, and this is the asking.
 *
 * ── Width AND height, with resize=contain. Never width alone. ──
 *
 * Verified against this project's storage: a width-only request leaves the
 * height untouched and returns a squashed image (a 3024x4032 photograph came
 * back as 640x4032). The cards crop by proportion - "the treated area is the
 * middle third" - so a squashed copy crops to the wrong part of the body, and
 * does so without any error. A square box with `contain` fits the photograph
 * inside it and keeps its shape, whichever way up it was taken. Do not
 * simplify this to one dimension.
 *
 * ── What is left alone ──
 *
 * Only an address in a public storage bucket is rewritten. A signed link, a
 * picture from somewhere else, a data: or blob: address and anything that is
 * not an address at all come back exactly as they went in, so a caller can
 * pass whatever it has.
 */

const PUBLIC_OBJECT = "/storage/v1/object/public/";
const PUBLIC_RENDER = "/storage/v1/render/image/public/";

/** Enough for a card on a sharp screen, zoomed in on the treated area. */
export const CARD_PHOTO_BOX = 1024;

/** The small square beside a patient's name. */
export const MARK_PHOTO_BOX = 192;

/** JPEG quality asked of the copy. The original is untouched either way. */
const QUALITY = 80;

export function resizedPhotoUrl(url: string, box: number): string;
export function resizedPhotoUrl(url: string | null | undefined, box: number): string | null;
export function resizedPhotoUrl(url: string | null | undefined, box: number): string | null {
  if (typeof url !== "string" || !url) return null;
  const side = Math.round(box);
  if (!Number.isFinite(side) || side <= 0) return url;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return url;
  if (!parsed.pathname.startsWith(PUBLIC_OBJECT)) return url;
  // A bucket with nothing after it is not a photograph.
  const rest = parsed.pathname.slice(PUBLIC_OBJECT.length);
  if (!rest.includes("/")) return url;

  parsed.pathname = PUBLIC_RENDER + rest;
  parsed.searchParams.set("width", String(side));
  parsed.searchParams.set("height", String(side));
  parsed.searchParams.set("resize", "contain");
  parsed.searchParams.set("quality", String(QUALITY));
  return parsed.toString();
}
