// Resending one journey message that did not arrive.
//
// Shared by the "Retry selected" button (comms-journey-actions) and the
// scheduled runner (comms-process-journeys) so a retry is the same operation
// however it was started - the clinic should never find that the button and the
// schedule behave differently.
//
// ── Why this updates the log row instead of adding one ──
//
// comms_journey_message_log is unique on (enrollment_id, node_id, channel):
// one row per step per patient, by design. A resend therefore overwrites the
// row with its new outcome. The attempt history is NOT lost by this - it lives
// in comms_journey_retries, one row per attempt, which is the whole reason that
// table exists.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sendWhatsAppTemplate, resolveTemplateVariables } from "./comms-whatsapp-send.ts";
import { toE164IN } from "./comms-phone.ts";
import { parseCanvas, nodeById } from "./comms-journey-graph.ts";

export interface ResendOutcome {
  /** The gateway took the message. */
  accepted?: boolean;
  /** There was nothing to do, and nothing went wrong. */
  skipped?: boolean;
  /** Why it was skipped or refused, in words for the failures page. */
  reason?: string;
  errorCode?: string | null;
  errorMessage?: string | null;
}

const SUCCESS = new Set(["accepted", "queued", "sending", "scheduled", "sent", "delivered", "read"]);
const FAILED = new Set(["failed", "undelivered"]);
const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** The same reading the failures page uses: a failure outranks a hopeful status. */
export function logAlreadyArrived(log: { status?: unknown; delivery_status?: unknown }): boolean {
  if (FAILED.has(lower(log.status)) || FAILED.has(lower(log.delivery_status))) return false;
  return SUCCESS.has(lower(log.status)) || SUCCESS.has(lower(log.delivery_status));
}

/**
 * Send one logged message again.
 *
 * Every refusal here is returned rather than thrown, because the caller is
 * either a loop over hundreds of rows or a button that must report per-patient.
 */
export async function resendJourneyMessage(
  admin: SupabaseClient,
  messageLogId: string,
  supabaseUrl: string,
): Promise<ResendOutcome> {
  const { data: log, error: logError } = await admin
    .from("comms_journey_message_log")
    .select("id, journey_id, enrollment_id, patient_id, node_id, channel, template_id, status, delivery_status")
    .eq("id", messageLogId)
    .maybeSingle();
  if (logError) return { reason: logError.message, errorMessage: logError.message };
  if (!log) return { skipped: true, reason: "That message is no longer in the log" };

  // Checked every time, not just when the page was last refreshed: between the
  // clinic selecting a row and this running, the message may well have arrived.
  if (logAlreadyArrived(log)) return { skipped: true, reason: "Already delivered" };

  if (log.patient_id) {
    const { data: excluded } = await admin
      .from("comms_journey_exclusions")
      .select("id")
      .eq("journey_id", log.journey_id)
      .eq("patient_id", log.patient_id)
      .maybeSingle();
    if (excluded) return { skipped: true, reason: "Excluded from this journey" };
  }

  const { data: journey } = await admin
    .from("comms_journeys")
    .select("id, canvas_data")
    .eq("id", log.journey_id)
    .maybeSingle();
  if (!journey) return { skipped: true, reason: "That journey is gone" };

  // The template comes from the canvas node, not from the log's template_id,
  // so a template the clinic has since corrected on the step is the one that
  // gets resent - which is the point when 63024 paused the original.
  const node = nodeById(parseCanvas(journey.canvas_data), String(log.node_id ?? ""));
  const templateId = (node?.data?.template_id as string | undefined) ?? (log.template_id as string | undefined);
  if (!templateId) return { reason: "That step no longer has a template", errorMessage: "No template on the step" };

  const { data: patient } = await admin
    .from("patients")
    .select("id, first_name, last_name, phone, last_visit_date")
    .eq("id", log.patient_id)
    .maybeSingle();
  const phone = toE164IN(patient?.phone);
  if (!phone) return { reason: "No usable phone number", errorMessage: "No usable phone number" };

  const { data: tpl } = await admin
    .from("comms_whatsapp_templates")
    .select("twilio_content_sid")
    .eq("id", templateId)
    .maybeSingle();
  if (!tpl?.twilio_content_sid) return { reason: "Template is not synced with Twilio", errorMessage: "Template not synced" };

  const contentVariables = resolveTemplateVariables(
    node?.data?.variables as Record<string, string> | undefined,
    patient || {},
  );

  let result: Awaited<ReturnType<typeof sendWhatsAppTemplate>>;
  try {
    result = await sendWhatsAppTemplate({
      phoneE164: phone,
      twilioContentSid: tpl.twilio_content_sid,
      contentVariables,
      statusCallbackUrl: `${supabaseUrl}/functions/v1/comms-whatsapp-status-webhook`,
    });
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : "WhatsApp provider request failed" };
  }

  // The row is cleared of the old failure as well as given the new outcome -
  // leaving a stale error_code behind would keep the patient on the failures
  // page for a code that no longer applies.
  await admin
    .from("comms_journey_message_log")
    .update({
      status: result.ok ? "sent" : "failed",
      twilio_message_sid: result.messageSid ?? null,
      delivery_status: null,
      error_code: result.ok ? null : result.errorCode ?? null,
      error_message: result.ok ? null : result.error ?? null,
      sent_at: new Date().toISOString(),
    })
    .eq("id", log.id);

  if (!result.ok) return { reason: result.error, errorCode: result.errorCode ?? null, errorMessage: result.error ?? null };
  return { accepted: true };
}
