// The Journey execution engine. Activation wakes it immediately and each non-empty pass queues
// another pass, so an audience larger than one batch keeps moving without waiting for a schedule.
// A managed background schedule is the recovery path for retries, delays and interrupted workers.
//
// Each pass: enrol any audience newly due from a comms_journey_schedules row, then walk every
// comms_journey_enrollments row that's due (next_action_at <= now()) one node forward through its
// journey's canvas_data graph. A status-webhook fast-path records Twilio delivery updates.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { authenticateCronRequest } from "../_shared/cron-auth.ts";
import { resolveAudience } from "../_shared/comms-audience.ts";
import { computeNextRun } from "../_shared/comms-schedule.ts";
import { sendWhatsAppTemplate, resolveTemplateVariables } from "../_shared/comms-whatsapp-send.ts";
import { toE164IN } from "../_shared/comms-phone.ts";
import { journeyRetryState, shouldContinueJourneyRun, MAX_RETRIES, RETRY_BACKOFF_MS } from "../_shared/comms-journey-run-state.ts";
import {
  parseCanvas,
  nodeById,
  findEntry,
  nextNodeId,
  upstreamMessageNode,
  DELAY_UNIT_MS,
  type CanvasData,
  type JourneyNode,
} from "../_shared/comms-journey-graph.ts";
import { resendJourneyMessage } from "../_shared/comms-journey-resend.ts";
import {
  RATE_LIMITED,
  classifyRetryOutcome,
  isRateLimitFailure,
  nextAttemptAt,
} from "../_shared/comms-journey-retry.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BATCH_SIZE = 50;
// If Twilio's status callback never arrives, don't leave a patient stuck forever.
const PENDING_DELIVERY_SAFETY_MS = 24 * 3_600_000;

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

async function runScheduleSweep(admin: SupabaseClient) {
  const { data: due } = await admin
    .from("comms_journey_schedules")
    .select("*, comms_journeys!inner(id, status, audience_config)")
    .lte("next_run_at", new Date().toISOString())
    .not("next_run_at", "is", null);

  for (const schedule of due || []) {
    const journey = schedule.comms_journeys as Row;
    if (journey?.status === "active") {
      try {
        const { patients } = await resolveAudience(admin, journey.audience_config);
        if (patients.length) {
          const rows = patients.map((p) => ({ journey_id: journey.id, patient_id: p.id, next_action_at: new Date().toISOString() }));
          // Patients already enrolled (unique(journey_id, patient_id)) are silently skipped, not re-enrolled.
          await admin.from("comms_journey_enrollments").upsert(rows, { onConflict: "journey_id,patient_id", ignoreDuplicates: true });
        }
      } catch (e) {
        console.error("comms-process-journeys: schedule sweep failed for journey", journey?.id, e instanceof Error ? e.message : e);
      }
    }
    const next = schedule.type === "recurring" ? computeNextRun(schedule, new Date()) : null;
    await admin.from("comms_journey_schedules").update({ next_run_at: next ? next.toISOString() : null }).eq("id", schedule.id);
  }
}

// ── Scheduled retries ──
//
// Rows the Status code failures page queued in comms_journey_retries, sent once
// not_before has passed. Paced and capped per run: the burst is what earned the
// 63049 refusal in the first place, so draining 325 of them at once would just
// buy another one.
const RETRY_BUDGET_PER_RUN = 20;
const RETRY_GAP_MS = 1_500;

/**
 * How long to let a dispatched resend settle before judging it.
 *
 * This is the subtle part. Twilio ACCEPTS a message and answers 201; the
 * refusal arrives minutes later on the status webhook, which writes it onto the
 * log row. So "the gateway took it" is not the same as "it arrived", and a
 * retry marked sent at dispatch would end the ladder at attempt one - the 48h
 * and 72h rungs would never run at all. Instead a dispatched row is revisited
 * once the webhook has had time, and reopened if the log now says it failed.
 */
const RETRY_SETTLE_MS = 15 * 60_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type RetryRow = Row;

async function markRetry(admin: SupabaseClient, id: string, values: Row) {
  await admin.from("comms_journey_retries").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id);
}

/** Queue the next rung, unless the ladder is spent. Returns whether one was queued. */
async function queueNextAttempt(admin: SupabaseClient, row: RetryRow, kind: string | null): Promise<boolean> {
  // A throttled send does not consume one of the patient's three attempts: the
  // gateway being busy says nothing about whether Meta will accept the message.
  const attempt = Number(row.attempt || 1);
  const next = nextAttemptAt(attempt, new Date(), Math.random, kind);
  if (!next) return false;
  const { error } = await admin.from("comms_journey_retries").insert({
    journey_id: row.journey_id,
    message_log_id: row.message_log_id,
    enrollment_id: row.enrollment_id,
    patient_id: row.patient_id,
    error_code: row.error_code,
    attempt: kind === RATE_LIMITED ? attempt : attempt + 1,
    not_before: next.toISOString(),
    status: "scheduled",
    created_by: row.created_by,
  });
  // The one-open-row-per-message index can reject this if somebody scheduled by
  // hand in the meantime. Their row is as good as ours, so this is not an error.
  if (error && error.code !== "23505") throw new Error(error.message);
  return !error;
}

/**
 * Reopen resends that the webhook has since reported as failed.
 *
 * Without this the ladder stops at the first dispatch - see RETRY_SETTLE_MS.
 */
async function reconcileDispatchedRetries(admin: SupabaseClient) {
  const { data, error } = await admin
    .from("comms_journey_retries")
    .select("*")
    .eq("status", "sent")
    .is("reconciled_at", null)
    .lt("updated_at", new Date(Date.now() - RETRY_SETTLE_MS).toISOString())
    .limit(200);
  if (error) {
    console.error("comms-process-journeys: could not reconcile retries", error.message);
    return;
  }

  const rows = (data || []) as RetryRow[];
  if (rows.length === 0) return;

  // Fetched separately rather than as an embed: an embed that PostgREST
  // rejects would fail this whole pass silently, and the ladder would simply
  // stop at attempt one with nothing in the logs to say why.
  const { data: logs } = await admin
    .from("comms_journey_message_log")
    .select("id, status, delivery_status, error_code, error_message")
    .in("id", [...new Set(rows.map((r) => String(r.message_log_id)))]);
  const logById = new Map((logs || []).map((l) => [l.id as string, l as Row]));

  for (const row of rows) {
    const log = logById.get(String(row.message_log_id)) ?? null;
    const status = String(log?.status ?? "").toLowerCase();
    const delivery = String(log?.delivery_status ?? "").toLowerCase();
    const failed = ["failed", "undelivered"].includes(status) || ["failed", "undelivered"].includes(delivery);
    // Delivered, read, or still in flight: either way there is nothing to
    // reopen. Stamping reconciled_at is what retires the row - without it the
    // markRetry below would bump updated_at and this row would come back here
    // every fifteen minutes for ever.
    if (!failed) {
      await markRetry(admin, row.id, { reconciled_at: new Date().toISOString() });
      continue;
    }

    const code = log?.error_code ? String(log.error_code) : null;
    const message = log?.error_message ? String(log.error_message) : null;
    const kind = isRateLimitFailure(code, message) ? RATE_LIMITED : row.error_code;
    const outcome = classifyRetryOutcome({ errorCode: code, errorMessage: message }, row.error_code);

    await markRetry(admin, row.id, {
      status: "failed",
      last_error_code: code,
      last_error: message,
      reconciled_at: new Date().toISOString(),
    });
    if (outcome === "retry") {
      try {
        await queueNextAttempt(admin, row, kind);
      } catch (e) {
        console.error("comms-process-journeys: could not queue the next retry", row.id, e instanceof Error ? e.message : e);
      }
    }
  }
}

async function runScheduledRetries(admin: SupabaseClient, supabaseUrl: string) {
  await reconcileDispatchedRetries(admin);

  const { data, error } = await admin
    .from("comms_journey_retries")
    .select("*")
    .eq("status", "scheduled")
    .lte("not_before", new Date().toISOString())
    .order("not_before", { ascending: true })
    // A wider pool than the budget, because the paused rows are dropped below.
    // Taking exactly the budget here would let a paused journey's overdue rows
    // fill every pass and starve the active ones indefinitely.
    .limit(RETRY_BUDGET_PER_RUN * 10);
  if (error) {
    console.error("comms-process-journeys: could not read due retries", error.message);
    return 0;
  }

  const candidates = (data || []) as RetryRow[];
  if (candidates.length === 0) return 0;

  // Only active journeys. A paused campaign's retries wait where they are
  // rather than going out behind the clinic's back. Filtered here rather than
  // with an embedded !inner, for the reason given in the reconcile above.
  const { data: journeys } = await admin
    .from("comms_journeys")
    .select("id, status")
    .in("id", [...new Set(candidates.map((r) => String(r.journey_id)))]);
  const active = new Set((journeys || []).filter((j) => j.status === "active").map((j) => j.id as string));

  const due = candidates.filter((r) => active.has(String(r.journey_id))).slice(0, RETRY_BUDGET_PER_RUN);
  for (let i = 0; i < due.length; i++) {
    const row = due[i];
    try {
      const outcome = await resendJourneyMessage(admin, String(row.message_log_id), supabaseUrl);
      const verdict = classifyRetryOutcome(outcome, row.error_code);

      if (verdict === "sent") {
        // "Dispatched", not "arrived" - reconcileDispatchedRetries has the last word.
        await markRetry(admin, row.id, { status: "sent", last_error_code: null, last_error: null });
      } else if (verdict === "cancelled") {
        await markRetry(admin, row.id, { status: "cancelled", last_error: outcome.reason ?? "Nothing to retry" });
      } else {
        const kind = isRateLimitFailure(outcome.errorCode, outcome.errorMessage) ? RATE_LIMITED : row.error_code;
        await markRetry(admin, row.id, {
          status: "failed",
          last_error_code: outcome.errorCode ?? null,
          last_error: outcome.errorMessage ?? outcome.reason ?? null,
        });
        if (verdict === "retry") await queueNextAttempt(admin, row, kind);
      }
    } catch (e) {
      console.error("comms-process-journeys: retry failed", row.id, e instanceof Error ? e.message : e);
    }
    if (i < due.length - 1) await pause(RETRY_GAP_MS);
  }
  return due.length;
}

/** Every worker write is guarded by its claim token. A slow, superseded worker cannot move a row
 * that a later worker has already claimed. Clearing the lease also makes the row visible to retries. */
async function updateClaimed(admin: SupabaseClient, enrollment: Row, values: Row) {
  const { error } = await admin
    .from("comms_journey_enrollments")
    .update({ ...values, processing_token: null, processing_until: null })
    .eq("id", enrollment.id)
    .eq("processing_token", enrollment.processing_token);
  if (error) throw new Error(error.message);
}

async function completeEnrollment(admin: SupabaseClient, enrollment: Row) {
  await updateClaimed(admin, enrollment, { status: "completed" });
}

async function advanceTo(admin: SupabaseClient, enrollment: Row, nodeId: string, nextActionAt = new Date()) {
  await updateClaimed(admin, enrollment, {
    status: "active",
    current_node_id: nodeId,
    next_action_at: nextActionAt.toISOString(),
  });
}

async function retryOrFail(admin: SupabaseClient, enrollment: Row, retryStatus: "active" | "pending_delivery" = "active") {
  const retry = journeyRetryState(enrollment.retry_count || 0);
  await updateClaimed(admin, enrollment, {
    status: retry.terminal ? "failed" : retryStatus,
    retry_count: retry.retries,
    next_action_at: retry.nextActionAt ?? enrollment.next_action_at,
  });
}

async function processMessageNode(admin: SupabaseClient, journeyId: string, node: JourneyNode, enrollment: Row, supabaseUrl: string) {
  const patient = enrollment.patients as Row | null;
  const phone = patient?.phone_e164 as string | undefined;
  const templateId = node.data.template_id as string | undefined;

  const fail = async (message: string) => {
    const { error: logError } = await admin.from("comms_journey_message_log").upsert(
      {
        journey_id: journeyId, enrollment_id: enrollment.id, patient_id: enrollment.patient_id,
        node_id: node.id, channel: "whatsapp", template_id: templateId ?? null,
        status: "failed", error_message: message, sent_at: new Date().toISOString(),
      },
      { onConflict: "enrollment_id,node_id,channel" },
    );
    if (logError) throw new Error(logError.message);
    await updateClaimed(admin, enrollment, { status: "failed" });
  };

  // Somebody the clinic took off this campaign on the failures page. They are
  // completed rather than failed: there is nothing wrong here, the journey is
  // simply over for them. Their other WhatsApp - appointments, invoices,
  // prescriptions - is untouched, because those senders never read this table.
  if (enrollment.patient_id) {
    const { data: excluded } = await admin
      .from("comms_journey_exclusions")
      .select("id")
      .eq("journey_id", journeyId)
      .eq("patient_id", enrollment.patient_id)
      .maybeSingle();
    if (excluded) return completeEnrollment(admin, enrollment);
  }

  if (!phone) return fail("No usable phone number for this patient");
  if (!templateId) return fail("Message step has no template selected");

  const { data: tpl, error: templateError } = await admin.from("comms_whatsapp_templates").select("twilio_content_sid").eq("id", templateId).maybeSingle();
  if (templateError) throw new Error(templateError.message);
  if (!tpl?.twilio_content_sid) return fail("Template is not synced with Twilio yet");

  // A queued row exists before the external call, so the logs show an attempted send even if the
  // provider request fails. The same row is updated with the provider SID and every later status.
  const { error: queuedError } = await admin.from("comms_journey_message_log").upsert(
    {
      journey_id: journeyId, enrollment_id: enrollment.id, patient_id: enrollment.patient_id,
      node_id: node.id, channel: "whatsapp", template_id: templateId,
      status: "queued", twilio_message_sid: null, delivery_status: null,
      error_code: null, error_message: null, sent_at: new Date().toISOString(),
    },
    { onConflict: "enrollment_id,node_id,channel" },
  );
  if (queuedError) throw new Error(queuedError.message);

  const contentVariables = resolveTemplateVariables(node.data.variables as Record<string, string> | undefined, patient || {});
  const statusCallbackUrl = `${supabaseUrl}/functions/v1/comms-whatsapp-status-webhook`;
  let result: Awaited<ReturnType<typeof sendWhatsAppTemplate>>;
  try {
    result = await sendWhatsAppTemplate({ phoneE164: phone, twilioContentSid: tpl.twilio_content_sid, contentVariables, statusCallbackUrl });
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : "WhatsApp provider request failed" };
  }

  const { error: logError } = await admin.from("comms_journey_message_log").upsert(
    {
      journey_id: journeyId, enrollment_id: enrollment.id, patient_id: enrollment.patient_id,
      node_id: node.id, channel: "whatsapp", template_id: templateId,
      status: result.ok ? "sent" : "failed", twilio_message_sid: result.messageSid ?? null,
      error_message: result.error ?? null, sent_at: new Date().toISOString(),
    },
    { onConflict: "enrollment_id,node_id,channel" },
  );
  if (logError) throw new Error(logError.message);

  if (!result.ok) {
    await retryOrFail(admin, enrollment);
    return;
  }

  // Normally comms-whatsapp-status-webhook advances this the moment Twilio confirms delivery/read.
  // next_action_at here is only the safety net if that callback never shows up.
  await updateClaimed(admin, enrollment, {
    status: "pending_delivery",
    retry_count: 0,
    next_action_at: new Date(Date.now() + PENDING_DELIVERY_SAFETY_MS).toISOString(),
  });
}

async function processDecisionNode(admin: SupabaseClient, canvas: CanvasData, node: JourneyNode, enrollment: Row) {
  const target = upstreamMessageNode(canvas, node.id);
  let matched = false;
  if (target) {
    const { data: log } = await admin
      .from("comms_journey_message_log")
      .select("status, delivery_status")
      .eq("enrollment_id", enrollment.id)
      .eq("node_id", target.id)
      .maybeSingle();
    if (log) {
      const s = String(log.status || "").toLowerCase();
      const d = String(log.delivery_status || "").toLowerCase();
      const isRead = s === "read" || d === "read";
      const isDelivered = isRead || s === "delivered" || d === "delivered";
      const isFailed = s === "failed" || d === "failed" || s === "undelivered" || d === "undelivered";
      switch (node.data.condition) {
        case "wa_delivered": matched = isDelivered; break;
        case "wa_read": matched = isRead; break;
        case "wa_failed": matched = isFailed; break;
      }
    }
  }
  const next = nextNodeId(canvas, node.id, matched ? "yes" : "no");
  if (next) await advanceTo(admin, enrollment, next);
  else await completeEnrollment(admin, enrollment);
}

async function processEnrollment(admin: SupabaseClient, journeyId: string, canvas: CanvasData, enrollment: Row, supabaseUrl: string) {
  const node = nodeById(canvas, enrollment.current_node_id) ?? findEntry(canvas);
  if (!node) return completeEnrollment(admin, enrollment);

  switch (node.type) {
    case "entry": {
      const next = nextNodeId(canvas, node.id);
      if (next) await advanceTo(admin, enrollment, next);
      else await completeEnrollment(admin, enrollment);
      return;
    }
    case "message":
      return processMessageNode(admin, journeyId, node, enrollment, supabaseUrl);
    case "delay": {
      const ms = Number(node.data.duration || 0) * DELAY_UNIT_MS[node.data.unit || "hours"];
      const next = nextNodeId(canvas, node.id);
      if (!next) return completeEnrollment(admin, enrollment);
      await advanceTo(admin, enrollment, next, new Date(Date.now() + ms));
      return;
    }
    case "decision":
      return processDecisionNode(admin, canvas, node, enrollment);
    case "exit":
    default:
      return completeEnrollment(admin, enrollment);
  }
}

async function claimEnrollments(admin: SupabaseClient, journeyId: string, status: "active" | "pending_delivery", limit: number) {
  const { data, error } = await admin.rpc("comms_claim_journey_enrollments", {
    p_journey_id: journeyId,
    p_status: status,
    p_limit: limit,
  });
  if (error) throw new Error(error.message);
  return (data || []) as Row[];
}

async function patientsById(admin: SupabaseClient, enrollments: Row[]) {
  const ids = [...new Set(enrollments.map((e) => e.patient_id as string))];
  if (!ids.length) return new Map<string, Row>();
  const { data, error } = await admin.from("patients").select("id, first_name, last_name, phone, last_visit_date").in("id", ids);
  if (error) throw new Error(error.message);
  return new Map((data || []).map((patient) => [patient.id, patient as Row]));
}

/** Resolve one claimed pending-delivery row from the latest callback state we have. */
async function revivePendingDelivery(admin: SupabaseClient, canvas: CanvasData, enrollment: Row) {
  const { data: log } = await admin
    .from("comms_journey_message_log")
    .select("status, delivery_status")
    .eq("enrollment_id", enrollment.id)
    .eq("node_id", enrollment.current_node_id)
    .maybeSingle();
  const s = String(log?.status || "").toLowerCase();
  const d = String(log?.delivery_status || "").toLowerCase();
  if (s === "failed" || d === "failed" || s === "undelivered" || d === "undelivered") {
    await updateClaimed(admin, enrollment, { status: "failed" });
    return;
  }
  // Delivered/read/sent, or the callback genuinely never arrived - either way, move on rather
  // than leaving the patient stuck forever.
  const next = nextNodeId(canvas, enrollment.current_node_id);
  if (next) await advanceTo(admin, enrollment, next);
  else await completeEnrollment(admin, enrollment);
}

function queueContinuation(supabaseUrl: string) {
  const cronSecret = Deno.env.get("LOVABLE_CRON_SECRET");
  if (!cronSecret) {
    console.error("comms-process-journeys: cannot continue because LOVABLE_CRON_SECRET is not configured");
    return;
  }
  const work = fetch(`${supabaseUrl}/functions/v1/comms-process-journeys`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cronSecret}` },
  }).then(async (response) => {
    if (!response.ok) console.error("comms-process-journeys: continuation failed", response.status, await response.text());
  }).catch((e) => console.error("comms-process-journeys: continuation request failed", e instanceof Error ? e.message : e));

  // Keep the follow-up request alive after this response. The scheduled recovery pass remains the
  // backstop if the isolate is stopped before the follow-up completes.
  // @ts-ignore - EdgeRuntime is provided by Supabase Edge Runtime
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) {
    // @ts-ignore - EdgeRuntime is provided by Supabase Edge Runtime
    EdgeRuntime.waitUntil(work);
  } else {
    work.catch(() => undefined);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = authenticateCronRequest(req);
  if (denied) return denied;

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    await runScheduleSweep(admin);

    // Before the enrollment walk: a retry that is due has already waited at
    // least 24 hours for its slot and should not queue behind a fresh batch.
    let retried = 0;
    try {
      retried = await runScheduledRetries(admin, supabaseUrl);
    } catch (e) {
      // A failure here must not stop the journeys themselves from running.
      console.error("comms-process-journeys: scheduled retries failed", e instanceof Error ? e.message : e);
    }

    const { data: journeys, error: journeysError } = await admin.from("comms_journeys").select("id, canvas_data").eq("status", "active").order("id");
    if (journeysError) throw new Error(journeysError.message);
    let processed = 0;
    let failed = 0;

    for (const journey of journeys || []) {
      const canvas = parseCanvas(journey.canvas_data);

      const stale = await claimEnrollments(admin, journey.id, "pending_delivery", 200);
      for (const enrollment of stale) {
        processed++;
        try {
          await revivePendingDelivery(admin, canvas, enrollment);
        } catch (e) {
          failed++;
          console.error("comms-process-journeys: pending-delivery recovery failed", enrollment.id, e instanceof Error ? e.message : e);
          await retryOrFail(admin, enrollment, "pending_delivery").catch((retryError) => console.error("comms-process-journeys: could not release recovery claim", retryError));
        }
      }

      const enrollments = await claimEnrollments(admin, journey.id, "active", BATCH_SIZE);
      const patients = await patientsById(admin, enrollments);
      for (const row of enrollments) {
        const patient = patients.get(row.patient_id);
        const enrollment: Row = { ...row, patients: patient ? { ...patient, phone_e164: toE164IN(patient.phone) } : null };
        processed++;
        try {
          await processEnrollment(admin, journey.id, canvas, enrollment, supabaseUrl);
        } catch (e) {
          failed++;
          console.error("comms-process-journeys: enrollment failed", enrollment.id, e instanceof Error ? e.message : e);
          await retryOrFail(admin, enrollment).catch((retryError) => console.error("comms-process-journeys: could not release enrollment claim", retryError));
        }
      }
    }

    // Any work done can expose more immediate work: another audience batch, or the next canvas node.
    // An empty pass stops the chain; future retries/delays are covered by the recovery schedule.
    if (shouldContinueJourneyRun(processed)) queueContinuation(supabaseUrl);

    return new Response(JSON.stringify({ ok: true, processed, failed, retried, continuation_queued: shouldContinueJourneyRun(processed) }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("comms-process-journeys failed", e instanceof Error ? e.message : e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unexpected error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
