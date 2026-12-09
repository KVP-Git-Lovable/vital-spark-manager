/**
 * The handout as a PDF, so it can be sent to a patient on WhatsApp.
 *
 * ── Why the browser makes it and not an edge function ──
 *
 * The invoice and prescription PDFs are built server-side with pdf-lib, and
 * this one deliberately is not. pdf-lib has no complex-script shaping: hand it
 * Kannada, Malayalam or Devanagari and the vowel signs and conjuncts land in
 * the wrong places. It would not throw - it would quietly produce a document
 * that reads as nonsense to the patient and as fine to the clinician, who does
 * not read the script. A browser shapes those scripts correctly because that is
 * its job, so the document is laid out in a browser and photographed.
 *
 * ── Why html-to-image and not html2canvas ──
 *
 * html2canvas was tried first and rejected on the evidence. It does not use
 * the browser's layout: it walks the DOM and positions each word itself, which
 * for Kannada split ಸಿಟ್ಟಿಂಗ್‌ಗಳು into three pieces across a gap and detached
 * the full stops from their sentences - and did the same, more subtly, to the
 * English line, printing "in general . It is not". That is the exact failure
 * this whole approach exists to avoid. html-to-image renders through an SVG
 * foreignObject, so the engine lays the text out and this only photographs the
 * result.
 *
 * ── What that costs, plainly ──
 *
 * The text in this PDF is an image. It cannot be selected, searched or copied
 * out, and the file is larger than a text PDF would be. For a sheet a patient
 * reads on a phone that is an acceptable trade; for anything the clinic needs
 * to pull text out of later, it would not be.
 *
 * ── The pieces it reuses ──
 *
 * patientHandoutHtml, unchanged - the same document the Print button sends to
 * the printer. One source for screen, paper and PDF, which is the property the
 * handout kept losing.
 */

import { patientHandoutHtml } from "@/lib/patientHandout";

/** A4 at 96dpi, which is what a browser lays out in. */
const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
/** A4 in millimetres, which is what jsPDF measures in. */
const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;

/**
 * Render a self-contained HTML document into an offscreen frame.
 *
 * Offscreen rather than hidden: display:none and visibility:hidden both give
 * html2canvas an element with no layout to photograph. Parked far off to the
 * left instead, where it lays out fully and nobody sees it.
 */
async function layOut(html: string, settleMs: number): Promise<HTMLIFrameElement> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${A4_WIDTH_PX}px;height:${A4_HEIGHT_PX}px;border:0;`;
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error("The PDF could not be prepared in this browser.");
  }
  doc.open();
  doc.write(html);
  doc.close();

  // Pictures are data URIs and decode locally, but the Indic webfont is a
  // network fetch and laying out before it lands produces a page of fallback
  // glyphs - or, worse, of tofu boxes.
  await new Promise<void>((done) => {
    const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts?.ready) void fonts.ready.then(() => done());
    else done();
  });
  await new Promise((r) => setTimeout(r, settleMs));
  return frame;
}

export interface HandoutPdfResult {
  blob: Blob;
  pages: number;
}

export interface PdfSlice {
  /** Where this page starts in the captured canvas, in canvas pixels. */
  top: number;
  /** How tall it is there. The last page is short, not padded. */
  height: number;
  /** And how tall it is on the A4 page, in millimetres. */
  heightMm: number;
}

/**
 * One tall photograph of the document, cut into A4 pages.
 *
 * Pulled out of the render loop because this is the part that goes quietly
 * wrong: an off-by-one gives a thin repeated band at every page join, and
 * stretching the last slice to a full page gives a final sheet with a
 * half-page of white and the footer floating in the middle of it. Neither
 * throws, and both are only visible once somebody prints the thing.
 *
 * The last page keeps its real height, and jsPDF is told to draw it at the
 * proportional height rather than a full page - so the content ends where it
 * ends.
 */
export function pdfPageSlices(canvasWidth: number, canvasHeight: number): PdfSlice[] {
  if (canvasWidth <= 0 || canvasHeight <= 0) return [];
  const pageHeightPx = Math.floor((canvasWidth * A4_HEIGHT_MM) / A4_WIDTH_MM);
  if (pageHeightPx <= 0) return [];

  const slices: PdfSlice[] = [];
  for (let top = 0; top < canvasHeight; top += pageHeightPx) {
    const height = Math.min(pageHeightPx, canvasHeight - top);
    slices.push({ top, height, heightMm: (height * A4_WIDTH_MM) / canvasWidth });
  }
  return slices;
}

/**
 * The handout, as a PDF blob.
 *
 * `html` is injected so this can be tested, and so the caller - which already
 * fetched the logo, the cover and the pictures for the print path - does not
 * fetch them twice.
 */
export async function handoutPdfFromHtml(
  html: string,
  options: { settleMs?: number } = {},
): Promise<HandoutPdfResult> {
  const [{ toCanvas }, { jsPDF }] = await Promise.all([
    import("html-to-image"),
    import("jspdf"),
  ]);

  const frame = await layOut(html, options.settleMs ?? 600);
  try {
    const body = frame.contentDocument?.body;
    if (!body) throw new Error("The PDF could not be prepared in this browser.");

    // The real content height, not the frame's: an article longer than one
    // page overflows the 1123px frame, and capturing the frame would simply
    // cut the rest off.
    const height = Math.max(body.scrollHeight, A4_HEIGHT_PX);
    const canvas = await toCanvas(body, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      width: A4_WIDTH_PX,
      height,
    });

    const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    const slices = pdfPageSlices(canvas.width, canvas.height);
    if (!slices.length) throw new Error("The handout came out empty.");

    slices.forEach((slice, page) => {
      // One canvas per page rather than one tall image shifted by a negative
      // offset: jsPDF keeps a full copy of every image it is handed, so the
      // offset trick embeds the whole document again for every page.
      const sheet = document.createElement("canvas");
      sheet.width = canvas.width;
      sheet.height = slice.height;
      const ctx = sheet.getContext("2d");
      if (!ctx) throw new Error("The PDF could not be prepared in this browser.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.drawImage(canvas, 0, slice.top, canvas.width, slice.height, 0, 0, canvas.width, slice.height);

      if (page > 0) doc.addPage();
      doc.addImage(
        sheet.toDataURL("image/jpeg", 0.9),
        "JPEG",
        0, 0,
        A4_WIDTH_MM,
        slice.heightMm,
        undefined,
        "FAST",
      );
    });

    return { blob: doc.output("blob"), pages: slices.length };
  } finally {
    // Always, including on the throw paths above: a frame left in the document
    // keeps its whole rendered page in memory, and this runs on a clinic
    // machine that stays open all day.
    frame.remove();
  }
}

/** The handout for one article, as a PDF. */
export async function handoutPdf(
  article: Parameters<typeof patientHandoutHtml>[0],
  opts: Parameters<typeof patientHandoutHtml>[1] = {},
): Promise<HandoutPdfResult> {
  return handoutPdfFromHtml(patientHandoutHtml(article, opts));
}

/**
 * Where a built handout lives so Twilio can fetch it.
 *
 * Keyed by article and language, never by patient: the file is the article and
 * nothing else, so the same PDF serves every patient having that treatment and
 * the bucket can be public without publishing anything about anybody.
 *
 * ── Why the title is in the address ──
 *
 * WhatsApp names an attachment after the last part of its address, and the
 * patient cannot rename it. Stored as `<article>/en.pdf`, every handout the
 * clinic sent arrived on the patient's phone called "en.pdf". So the file is
 * named after the article, and the language moves up into the folder.
 *
 * Always the article's ENGLISH title, reduced to plain letters: a storage
 * address cannot carry Kannada, and a name the receptionist can read back
 * over the phone is worth more than one in the patient's script.
 */
export function handoutStoragePath(articleId: string, language: string, title?: string | null): string {
  return `${articleId}/${language}/${handoutFileName(title)}`;
}

/** A file name a phone will show as it is: letters, digits and hyphens. */
export function handoutFileName(title?: string | null): string {
  const plain = String(title ?? "")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return `${plain || "Patient-information"}.pdf`;
}
