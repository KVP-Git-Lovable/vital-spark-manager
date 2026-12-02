import { maskRects, type FaceBoxes, type MaskRect } from "@/lib/faceMask";

/**
 * Burning the bars into a copy of a photograph.
 *
 * The patient-facing service view references only this copy, so the original
 * address never appears in that page. That is the difference between this and
 * a CSS blur, which hid a photograph visually while leaving its real URL in
 * the markup.
 *
 * Shaped after cropImageFile.ts - canvas, drawImage, toBlob - with
 * compareImage.ts's loader, which fetches to a blob URL precisely so the
 * canvas is never tainted and toBlob cannot throw at the last step.
 *
 * ── Why this throws rather than returning something ──
 *
 * Every failure here must end with NO FILE. A half-drawn canvas, a decode that
 * went wrong, a rectangle list that came back empty - any of those returning a
 * blob would put an unmasked face in the bucket under a name that says
 * "masked", and the view trusts that name. So the only two outcomes are a
 * fully masked image or an exception.
 */

/** Just the parts of a 2D context used here, so a test can record the calls. */
export interface MaskTarget {
  drawImage(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillStyle: string | CanvasGradient | CanvasPattern;
}

/** Flat black. Not translucent: a patient must not be recognisable through it. */
export const MASK_FILL = "#000000";

/** JPEG, and high quality - the clinical detail outside the bars is the point. */
const MASK_TYPE = "image/jpeg";
const MASK_QUALITY = 0.92;

/**
 * Draw the photograph, then the bars over it.
 *
 * Exported for its own test: jsdom has no 2D context, so the only way to check
 * the drawing is to record the calls, exactly as compareExport.ts does.
 */
export function drawMasked(
  ctx: MaskTarget,
  image: CanvasImageSource,
  width: number,
  height: number,
  rects: MaskRect[],
): void {
  if (!rects.length) {
    // Reached only if the caller skipped its own check. Drawing the photograph
    // and no bars would produce an unmasked file called a mask.
    throw new Error("Refusing to write a mask with nothing masked");
  }
  ctx.drawImage(image, 0, 0, width, height);
  ctx.fillStyle = MASK_FILL;
  for (const r of rects) ctx.fillRect(r.x, r.y, r.w, r.h);
}

/**
 * Fetch and decode one photograph.
 *
 * Through fetch and a blob URL rather than putting the remote address on an
 * Image: a cross-origin image taints the canvas, and a tainted canvas throws
 * on toBlob - the mask would fail at the very last step, after all the work.
 */
async function loadPhoto(url: string): Promise<HTMLImageElement> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read the photo (${response.status})`);
  const objectUrl = URL.createObjectURL(await response.blob());
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not decode the photo"));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** The masked copy, or an exception. Never a partly masked one. */
export async function maskPhoto(url: string, boxes: FaceBoxes): Promise<Blob> {
  const img = await loadPhoto(url);
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  if (!width || !height) throw new Error("The photo has no size");

  const rects = maskRects(boxes, width, height);
  if (!rects.length) throw new Error("Nothing to mask on this photo");

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot prepare the picture");

  drawMasked(ctx, img, width, height, rects);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the masked photo"))),
      MASK_TYPE,
      MASK_QUALITY,
    );
  });
}
