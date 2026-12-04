/**
 * The two ways a treatment handout can reach a patient's WhatsApp.
 *
 * Separated from index.ts so the parameter building can be read and tested
 * without Twilio, which is where the mistakes live: a missing whatsapp: prefix
 * or a ContentVariables key that does not match the approved template fails at
 * Meta with a number, not a sentence.
 */

const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

function withPrefix(n: string): string {
  return n.startsWith("whatsapp:") ? n : `whatsapp:${n}`;
}

/** True when the patient's last message to the clinic is under 24 hours old. */
export function isWithinServiceWindow(lastInboundAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!lastInboundAt) return false;
  const t = new Date(lastInboundAt).getTime();
  if (Number.isNaN(t)) return false;
  const age = now.getTime() - t;
  return age >= 0 && age < SERVICE_WINDOW_MS;
}

/**
 * The body of the approved WhatsApp template, written down here.
 *
 * The template itself lives at Meta and cannot be read from the code, so this
 * records what was submitted. It matters because a patient inside the 24-hour
 * window is sent a free-form message built below, and one outside it is sent
 * this template - and the two should not greet the same patient differently
 * depending on when they last wrote. The test holds them to each other.
 *
 * It does not start or end with a variable: WhatsApp refuses a template body
 * that does, which is why "Hello " and "Thank you." are not decoration.
 */
export const HANDOUT_TEMPLATE_BODY =
  "Hello {{1}}, here is the information sheet for your {{2}} at The Skin Clinic. Thank you.";

/** What the patient reads above the attachment, inside the 24-hour window. */
export function handoutBody(name: string, treatment: string): string {
  const who = name.trim().split(/\s+/)[0] || "there";
  return HANDOUT_TEMPLATE_BODY
    .replace("{{1}}", who)
    .replace("{{2}}", treatment.trim());
}

/**
 * Inside the window: an ordinary message carrying the PDF.
 *
 * This is the only shape that can attach a document without a template, and it
 * is only legal while the patient has written to the clinic recently - Meta
 * refuses it otherwise with Twilio error 63016.
 */
export function handoutSessionParams(
  phoneE164: string, from: string, pdfUrl: string, name: string, treatment: string,
): URLSearchParams {
  return new URLSearchParams({
    To: withPrefix(phoneE164),
    From: withPrefix(from),
    Body: handoutBody(name, treatment),
    MediaUrl: pdfUrl,
  });
}

/**
 * The part of a handout URL that the approved template interpolates.
 *
 * Twilio supports a variable in a media URL only AFTER the domain - its own
 * example is `www.twilio.com/images/{{1}}` - so the approved template carries
 * the bucket's address literally and takes just `<articleId>/<language>.pdf`
 * as its third variable. A template built around a bare `{{3}}` standing for
 * the whole URL is the shape that gets rejected.
 *
 * It is the better shape anyway: the domain is fixed inside the template at
 * Meta, so the clinic's WhatsApp number cannot be made to attach a file from
 * anywhere else even if the check in index.ts were ever loosened.
 *
 * Returns null when the URL is not under the prefix at all, which index.ts has
 * already refused - belt and braces, so a future caller cannot smuggle a whole
 * URL through as a path.
 */
export function handoutMediaPath(pdfUrl: string, allowedPrefix: string): string | null {
  if (!pdfUrl.startsWith(allowedPrefix)) return null;
  const path = pdfUrl.slice(allowedPrefix.length);
  // No scheme, no host, no climbing out of the bucket.
  if (!path || path.startsWith("/") || path.includes("..") || path.includes("://")) return null;
  return path;
}

/**
 * Outside it: the approved media template, with the PDF's path as a variable.
 *
 * Numbered keys, because that is what Twilio's Content Template Builder writes
 * for {{1}}, {{2}}, {{3}} - the invoice sender sends named keys as well as
 * numbered ones, but its template was built with names. This one is specified
 * in the handover notes as numbered, so numbered is what it gets.
 */
export function handoutTemplateParams(
  phoneE164: string, from: string, contentSid: string, pdfPath: string, name: string, treatment: string,
): URLSearchParams {
  const who = name.trim().split(/\s+/)[0] || "there";
  return new URLSearchParams({
    To: withPrefix(phoneE164),
    From: withPrefix(from),
    ContentSid: contentSid,
    ContentVariables: JSON.stringify({ "1": who, "2": treatment.trim(), "3": pdfPath }),
  });
}

/**
 * Twilio's numbers, in words a receptionist can act on.
 *
 * 63016 is the one that will actually happen: it means the template is not
 * approved yet, or the patient has never written to the clinic and the
 * template path was not available.
 */
export function explainTwilioError(code: number | null | undefined, fallback: string): string {
  if (code === 63016) {
    return "WhatsApp will not deliver this because the patient has not messaged the clinic in the last 24 hours and the approved handout template is not in place yet.";
  }
  if (code === 63024 || code === 21655) {
    return "WhatsApp rejected the attachment. Check that the handout PDF link opens in a browser.";
  }
  if (code === 20404) {
    return "The handout template no longer exists in Twilio. It may have been deleted at Meta; it will need to be created and approved again.";
  }
  if (code === 63049) {
    return "Meta has capped messages of this kind to this patient for now. Try again later, or ask them to message the clinic first.";
  }
  return fallback;
}
