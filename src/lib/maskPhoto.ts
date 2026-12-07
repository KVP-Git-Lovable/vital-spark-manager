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
  drawImage(
    image: CanvasImageSource,
    sx: number, sy: number, sw: number, sh: number,
    dx: number, dy: number, dw: number, dh: number,
  ): void;
  drawImage(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
  save(): void;
  restore(): void;
  beginPath(): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  filter: string;
  imageSmoothingEnabled: boolean;
}

/**
 * How few pixels across a covered feature is reduced to before being blown
 * back up.
 *
 * This, not the blur, is what actually destroys the information: scaling an
 * eye down to six pixels throws the detail away, and no amount of sharpening
 * brings back what is no longer in the file. A blur on its own is a
 * convolution - reversible in principle, and visibly so when it is gentle
 * enough to look nice. So the mosaic does the protecting and the blur that
 * follows only makes it look like a soft smudge rather than a block pattern,
 * which is what the clinic asked for.
 */
const MOSAIC_ACROSS = 6;

/**
 * Which recipe drew a masked copy, recorded alongside it.
 *
 * Bump this whenever the drawing changes. A row on an older recipe is redrawn
 * rather than trusted: when the flat black bars became a blur, every copy
 * already in the bucket still had black burned into it, and without a version
 * to compare against nothing would ever have replaced them.
 */
export const MASK_RECIPE = "mosaic-blur-1";

/** Blur radius, as a share of the covered rectangle's smaller side. */
const BLUR_SHARE = 0.18;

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
  /**
   * What to read the shrunken pixels back from - the canvas being drawn on.
   *
   * The mosaic is two draws: the feature is written back over itself a few
   * pixels wide, then that same patch is read and blown up. The second draw
   * MUST read the canvas, because the small version only exists there. Read
   * the original image instead and all that is magnified is the top-left
   * corner of the feature, which is both wrong and not a mask. Defaults to
   * the image only so a test can record the calls without a canvas.
   */
  surface: CanvasImageSource = image,
): void {
  if (!rects.length) {
    // Reached only if the caller skipped its own check. Drawing the photograph
    // and nothing over it would produce an unmasked file called a mask.
    throw new Error("Refusing to write a mask with nothing masked");
  }
  ctx.drawImage(image, 0, 0, width, height);

  for (const r of rects) {
    // Clipped to the rectangle, so the smudge has a hard edge and cannot
    // bleed over the clinical detail around it - which is the part of the
    // photograph the patient is being shown.
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    // Down to a handful of pixels and straight back up. Smoothing off on the
    // way down so neighbouring detail is dropped rather than averaged back
    // in, and on again on the way up so the blocks come back soft.
    const across = Math.max(1, Math.min(MOSAIC_ACROSS, Math.floor(r.w)));
    const down = Math.max(1, Math.round(across * (r.h / Math.max(r.w, 1))));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(surface, r.x, r.y, r.w, r.h, r.x, r.y, across, down);
    ctx.imageSmoothingEnabled = true;
    ctx.filter = `blur(${Math.max(2, Math.round(Math.min(r.w, r.h) * BLUR_SHARE))}px)`;
    ctx.drawImage(surface, r.x, r.y, across, down, r.x, r.y, r.w, r.h);

    ctx.filter = "none";
    ctx.restore();
  }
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

  // The canvas is handed in as the surface: the blow-up step reads the
  // shrunken patch the step before it wrote there.
  drawMasked(ctx, img, width, height, rects, canvas);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the masked photo"))),
      MASK_TYPE,
      MASK_QUALITY,
    );
  });
}
