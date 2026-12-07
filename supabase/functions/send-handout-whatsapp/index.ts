import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import { corsHeaders, json, requireStaff, twilioCreds } from "../_shared/comms-auth.ts";
import { toE164IN } from "../_shared/comms-phone.ts";
import {
  explainTwilioError, handoutMediaPath, handoutSessionParams, handoutTemplateParams,
  isWithinServiceWindow,
} from "./template.ts";

/**
 * Send one treatment handout to a patient's WhatsApp.
 *
 * ── The gate ──
 *
 * Modelled on send-google-review-whatsapp, not on send-invoice-whatsapp. The
 * invoice sender takes a phone number straight out of its request body and
 * checks nothing at all, which makes it a way for anyone with the URL to send
 * from the clinic's number. This one requires active staff, and then reads the
 * patient through the CALLER's own access policies - so a staff member who may
 * not open a patient's record cannot send to their phone either, and the phone
 * number is the one on file rather than one supplied by the caller.
 *
 * ── The PDF is not patient data ──
 *
 * The caller passes a URL in the public `handouts` bucket, which is keyed by
 * article and language. It is checked against that bucket's public prefix
 * below, so this cannot be turned into a way to make the clinic's WhatsApp
 * number send an arbitrary link to a patient.
 */

const Body = z.object({
  patient_id: z.string().uuid(),
  pdf_url: z.string().url(),
  treatment: z.string().min(1).max(200),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Use POST to send a handout" }, 405);

  try {
    const denied = await requireStaff(req);
    if (denied) return denied;

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "A patient, a treatment name and a handout link are required" }, 400);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ ok: false, error: "Handout sender is not configured" }, 500);

    // Only ever a file this clinic built and published for the purpose. Without
    // this the function would forward any URL a caller handed it, from the
    // clinic's own WhatsApp number.
    const allowedPrefix = `${url.replace(/\/+$/, "")}/storage/v1/object/public/handouts/`;
    if (!parsed.data.pdf_url.startsWith(allowedPrefix)) {
      return json({ ok: false, error: "That handout link is not one this clinic published" }, 400);
    }

    // Read through the caller's existing access policies, not the service role.
    const client = createClient(url, anonKey, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });
    const { data: patient, error: patientError } = await client
      .from("patients").select("id, first_name, last_name, phone").eq("id", parsed.data.patient_id).maybeSingle();
    if (patientError) return json({ ok: false, error: "Could not read this patient's record" }, 403);
    if (!patient) return json({ ok: false, error: "Patient not found or not accessible" }, 404);

    const phone = toE164IN(patient.phone);
    if (!phone) return json({ ok: false, error: "This patient has no usable phone number on their record." }, 400);

    const creds = twilioCreds();
    const from = Deno.env.get("TWILIO_WHATSAPP_FROM");
    if (!creds || !from) {
      return json({ ok: false, error: "The WhatsApp sender is not configured. Please ask your administrator to check its settings." }, 503);
    }
    const templateSid = Deno.env.get("TWILIO_HANDOUT_TEMPLATE_SID");

    const admin = createClient(url, serviceKey);
    const { data: lastInbound } = await admin.from("whatsapp_conversations")
      .select("created_at").eq("phone", phone).eq("direction", "inbound")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    const inWindow = isWithinServiceWindow(lastInbound?.created_at);

    // A document cannot be attached to a plain message outside the 24-hour
    // window; only an approved media template can carry one. Said plainly here
    // rather than letting Twilio answer with 63016 and a number.
    if (!inWindow && !templateSid) {
      return json({
        ok: false,
        error: "This patient has not messaged the clinic in the last 24 hours, and the approved WhatsApp handout template is not set up yet. Ask them to send any message first, or ask your administrator to finish the template.",
      }, 503);
    }

    const name = String(patient.first_name ?? patient.last_name ?? "");
    // In the window the whole URL goes on MediaUrl. Outside it, only the path
    // does: the approved template carries the bucket's address itself, because
    // Twilio allows a variable in a media URL only after the domain.
    const mediaPath = handoutMediaPath(parsed.data.pdf_url, allowedPrefix);
    if (!inWindow && !mediaPath) {
      return json({ ok: false, error: "That handout link is not one this clinic published" }, 400);
    }
    const params = inWindow
      ? handoutSessionParams(phone, from, parsed.data.pdf_url, name, parsed.data.treatment)
      : handoutTemplateParams(phone, from, templateSid as string, mediaPath as string, name, parsed.data.treatment);

    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${creds.sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: creds.auth, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const code = typeof result?.code === "number" ? result.code : null;
      return json({
        ok: false,
        error: explainTwilioError(code, String(result?.message || "WhatsApp could not accept the handout")),
        code,
      }, 502);
    }
    if (!result?.sid) {
      return json({ ok: false, error: "WhatsApp did not confirm the handout. Check the delivery log before trying again." }, 502);
    }

    const { error: logError } = await admin.from("whatsapp_conversations").insert({
      phone,
      patient_id: parsed.data.patient_id,
      direction: "outbound",
      role: "assistant",
      content: `Treatment handout sent: ${parsed.data.treatment}`,
      message_sid: result.sid,
    });
    if (logError) console.error("Handout accepted but conversation recording failed");

    // One poll, a few seconds later, as the invoice sender does: Twilio accepts
    // the request long before Meta decides whether to deliver it, so without
    // this a refusal looks exactly like a success to whoever pressed the button.
    let deliveryStatus: string | null = null;
    let deliveryError: string | null = null;
    try {
      await new Promise((r) => setTimeout(r, 3000));
      const check = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${creds.sid}/Messages/${result.sid}.json`,
        { headers: { Authorization: creds.auth } },
      );
      const status = await check.json().catch(() => null);
      deliveryStatus = status?.status ?? null;
      if (status?.error_code) {
        deliveryError = explainTwilioError(Number(status.error_code), String(status.error_message || "WhatsApp could not deliver the handout"));
      }
    } catch {
      /* The message was accepted; not knowing its status yet is not a failure. */
    }

    return json({
      ok: true,
      messageSid: result.sid,
      recorded: !logError,
      mode: inWindow ? "session" : "template",
      deliveryStatus,
      deliveryError,
    });
  } catch {
    return json({ ok: false, error: "The handout could not be sent. Check the WhatsApp delivery log before trying again." }, 500);
  }
});
