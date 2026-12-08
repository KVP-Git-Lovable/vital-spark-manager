/**
 * What a prefill payload is allowed to fill on a new bill: never a line item.
 *
 * Billing can be opened from a procedure ("Create Invoice") or an appointment
 * ("New Bill"), and those screens stash a payload in sessionStorage. It used to
 * carry the visit's services and the visit's medicines, and Billing resolved
 * each one against the masters into a priced row.
 *
 * Neither belongs there. A doctor recommending a procedure is a clinical note,
 * not a decision about what to charge, and a prescribed medicine is not a sale -
 * the patient may buy it elsewhere or not at all. Both arrived on the bill
 * looking like figures somebody had agreed, and the biller deleted them.
 *
 * So the bill opens with the patient, the doctor and the visit it belongs to,
 * and one empty line. Whoever bills types what was actually charged.
 *
 * The rule lives here rather than in the screens that write the payload, and it
 * works by naming what may pass rather than by listing what may not: a payload
 * can grow a new key, and a new route into Billing can start sending one,
 * without either becoming a line on somebody's bill.
 */

/**
 * The one name for the stash, so three files cannot drift apart.
 *
 * Two screens write it and Billing reads it. It was a bare string in all
 * three, which nothing would have caught if one of them were renamed.
 */
export const BILLING_PREFILL_KEY = "billing_prefill";

/**
 * How long a stash may sit before Billing ignores it.
 *
 * It exists because the stash now opens the form on its own, without needing
 * anything in the URL to say so. A payload left behind by a navigation that
 * was abandoned must not pop a Create Invoice open on somebody's next,
 * unrelated visit to Billing. A minute is far longer than the hop from an
 * appointment to this page and far shorter than a shift.
 */
export const BILLING_PREFILL_MAX_AGE_MS = 60_000;

export interface BillingPrefillFields {
  patientId?: string;
  doctorId?: string;
  appointmentId?: string;
}

const id = (value: unknown): string | undefined => {
  const v = typeof value === "string" ? value.trim() : "";
  return v === "" ? undefined : v;
};

/** The three ids, and nothing else, from whatever was stashed. */
export function billingPrefillFields(payload: unknown): BillingPrefillFields {
  if (!payload || typeof payload !== "object") return {};
  const raw = payload as Record<string, unknown>;
  const out: BillingPrefillFields = {};
  const patientId = id(raw.patientId);
  const doctorId = id(raw.doctorId);
  const appointmentId = id(raw.appointmentId);
  if (patientId) out.patientId = patientId;
  if (doctorId) out.doctorId = doctorId;
  if (appointmentId) out.appointmentId = appointmentId;
  return out;
}

/** Parse the sessionStorage payload, surviving anything that is not JSON. */
export function readBillingPrefill(raw: string | null): BillingPrefillFields {
  if (!raw) return {};
  try {
    return billingPrefillFields(JSON.parse(raw));
  } catch {
    return {};
  }
}

/**
 * The stash, but only if it was written moments ago.
 *
 * ── Why Billing stopped asking the URL for permission ──
 *
 * "New Bill" on an appointment put the patient, the doctor and the visit in
 * sessionStorage and then navigated to /billing?newInvoice=1. Billing opened
 * and filled the form only when it saw that flag. One payload, two channels,
 * and the URL was the one that decided.
 *
 * The router then started quoting the flag to "1", the comparison stopped
 * matching, and the clinic got a blank Create Invoice from every appointment
 * for days - while billing from a patient's own record carried on working,
 * because the patient id travels there as a uuid and a uuid was not quoted.
 *
 * The router is fixed. This exists so that the next thing to happen to a
 * query string cannot do it again: the stash now carries its own permission,
 * and the flag is only still read for the patient-record route, which sends
 * no stash at all.
 */
export function readFreshBillingPrefill(
  raw: string | null,
  now: number,
): BillingPrefillFields {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  const stashedAt = (parsed as Record<string, unknown> | null)?.["stashedAt"];
  // No timestamp means it was not written by a screen that knows about this
  // rule, so it is not trusted to open anything by itself.
  if (typeof stashedAt !== "number" || !Number.isFinite(stashedAt)) return {};
  const age = now - stashedAt;
  // A stash from the future is a clock that moved, not a fresh intent.
  if (age < 0 || age > BILLING_PREFILL_MAX_AGE_MS) return {};
  return billingPrefillFields(parsed);
}

/** Whether a payload actually carries something worth opening the form for. */
export function hasBillingPrefill(fields: BillingPrefillFields): boolean {
  return !!(fields.patientId || fields.doctorId || fields.appointmentId);
}
