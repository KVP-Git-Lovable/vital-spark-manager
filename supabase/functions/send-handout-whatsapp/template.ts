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

/** What the patient reads above the attachment, inside the 24-hour window. */
export function handoutBody(name: string, treatment: string): string {
  const who = name.trim().split(/\s+/)[0] || "there";
  return `Hello ${who}, here is the information sheet for your ${treatment.trim()} at The Skin Clinic. Please read it before your visit, and reply here if you have any questions.`;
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
 * Outside it: the approved media template, with the PDF passed as a variable.
 *
 * Numbered keys, because that is what Twilio's Content Template Builder writes
 * for {{1}}, {{2}}, {{3}} - the invoice sender sends named keys as well as
 * numbered ones, but its template was built with names. This one is specified
 * in the handover notes as numbered, so numbered is what it gets.
 */
export function handoutTemplateParams(
  phoneE164: string, from: string, contentSid: string, pdfUrl: string, name: string, treatment: string,
): URLSearchParams {
  const who = name.trim().split(/\s+/)[0] || "there";
  return new URLSearchParams({
    To: withPrefix(phoneE164),
    From: withPrefix(from),
    ContentSid: contentSid,
    ContentVariables: JSON.stringify({ "1": who, "2": treatment.trim(), "3": pdfUrl }),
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
