/**
 * Make a photograph small enough to survive a clinic phone's connection.
 *
 * Photos go up exactly as the camera produced them. Over the last thirty days
 * that was 3,688 photographs and 4 GB: a median of 667 kB, which is fine, and
 * a tail that is not - 506 of them over 2 MB and the largest 6.7 MB. On the
 * clinic's mobile uplink a 6.7 MB file is a single request lasting the better
 * part of a minute, which is both the waiting and the red triangle: a long
 * upload on a moving phone is the one most likely to be cut off, and the
 * retry starts the whole thing again.
 *
 * ── What is given up, and what is not ──
 *
 * Re-encoding loses pixels, and these are clinical photographs, so the cap is
 * deliberately far above anything the app ever shows: 2048px on the longest
 * edge is 4 megapixels, while the viewer draws at most 1024 and the
 * before-and-after frames request 1024. A photo already under the threshold
 * is NOT touched at all - no re-encode, no generation loss, byte for byte
 * what the camera wrote.
 *
 * ── It never fails an upload ──
 *
 * Every path out of here returns a file. No canvas, an image the browser
 * cannot decode (an iPhone HEIC in a browser without the codec), a result
 * that came out bigger than the original - each one returns the original
 * untouched. Shrinking is an optimisation, and an optimisation that can fail
 * the thing it was meant to speed up is worse than none.
 */

/** Longest edge kept, in pixels. Four megapixels; the viewer shows one. */
export const MAX_UPLOAD_EDGE = 2048;

/**
 * Below this, a photo is left exactly as it is.
 *
 * The median upload is 667 kB and already arrives quickly. Re-encoding it
 * would cost quality for nothing.
 */
export const SHRINK_ABOVE_BYTES = 1_200_000;

/** JPEG quality for the re-encode. High: these are clinical photographs. */
export const JPEG_QUALITY = 0.85;

/** Formats that must never be re-encoded. */
const LEAVE_ALONE = ["image/svg+xml", "image/gif"];

/**
 * Is this worth re-encoding at all?
 *
 * Dimensions are optional because they are not known until the image has been
 * decoded, and the byte size alone is enough to decide whether decoding is
 * even worth attempting.
 */
export function shouldShrink(
  bytes: number,
  type: string,
  width?: number,
  height?: number,
): boolean {
  if (!type.startsWith("image/")) return false;
  if (LEAVE_ALONE.includes(type)) return false;
  if (!Number.isFinite(bytes) || bytes <= 0) return false;
  if (bytes > SHRINK_ABOVE_BYTES) return true;
  // Small file, but a huge canvas - a cropped screenshot, say. Still worth it.
  if (width && height && Math.max(width, height) > MAX_UPLOAD_EDGE) return true;
  return false;
}

/** The size to draw at. Never larger than the original. */
export function shrinkTo(
  width: number,
  height: number,
  maxEdge: number = MAX_UPLOAD_EDGE,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (!(longest > 0)) return { width: 1, height: 1 };
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** What the stored file should be called once it has been re-encoded. */
export function jpegName(original: string): string {
  const base = original.slice(original.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return `${stem || "photo"}.jpg`;
}

export interface Shrunk {
  /** What to upload. The original itself when nothing could be gained. */
  file: File;
  /** Whether this is a re-encoded copy rather than the camera's own bytes. */
  shrunk: boolean;
}

/**
 * A smaller copy of a photograph, or the original when that is not possible
 * or not worth it. Never throws.
 */
export async function shrinkForUpload(file: File): Promise<Shrunk> {
  const keep: Shrunk = { file, shrunk: false };
  try {
    if (!shouldShrink(file.size, file.type)) return keep;
    if (
      typeof createImageBitmap === "undefined" ||
      typeof document === "undefined"
    )
      return keep;

    const bitmap = await createImageBitmap(file);
    try {
      const { width, height } = shrinkTo(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return keep;
      ctx.drawImage(bitmap, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
      );
      // A re-encode that came out BIGGER is a worse file in every way.
      if (!blob || blob.size >= file.size) return keep;

      return {
        file: new File([blob], jpegName(file.name), {
          type: "image/jpeg",
          lastModified: file.lastModified,
        }),
        shrunk: true,
      };
    } finally {
      bitmap.close?.();
    }
  } catch {
    // An undecodable image is still a perfectly good upload.
    return keep;
  }
}
