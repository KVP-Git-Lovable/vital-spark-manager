/**
 * Which patients a journey genuinely failed to reach, and when to try again.
 *
 * The message log is not a list of failures; it is a list of attempts, and the
 * same patient appears in it more than once. Three things have to be stripped
 * out before a number can be put in front of the clinic:
 *
 *  - A patient messaged twice, failing then succeeding, is not a failure. The
 *    rows are separate and nothing links them but the patient.
 *  - Twilio writes the refusal onto the row it already has, so a log row can
 *    carry error_code 63049 AND status 'sent'. Eight rows look like that right
 *    now. Reading error_code alone would count them as still failing.
 *  - A patient who failed repeatedly is one person to contact, not three.
 *
 * Kept out of the component so the arithmetic can be tested without Supabase,
 * and so the reasoning above sits next to the code that depends on it.
 */

import { earliestRetryAt, spreadSchedule } from "./journeyRetry";

/** Any status that means the message got somewhere - on the row or its delivery. */
const SUCCESS_STATUSES = new Set([
  "accepted",
  "queued",
  "sending",
  "scheduled",
  "sent",
  "delivered",
  "read",
]);
const FAILURE_STATUSES = new Set(["failed", "undelivered"]);

export interface FailureLog {
  id: string;
  patient_id: string | null;
  status?: string | null;
  delivery_status?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  sent_at?: string | null;
}

const lower = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase();

/**
 * True when either column says the message did not arrive.
 *
 * Checked first, and allowed to overrule a hopeful status, because the two
 * columns disagree often: Twilio writes 'sent' the moment it accepts a message
 * and the refusal lands on the SAME ROW afterwards, in delivery_status. The
 * later word is the true one.
 */
export function isFailedLog(log: FailureLog): boolean {
  return (
    FAILURE_STATUSES.has(lower(log.status)) ||
    FAILURE_STATUSES.has(lower(log.delivery_status))
  );
}

/**
 * True when the message reached the network.
 *
 * A failure on either column disqualifies the row outright. Without that, a row
 * reading status 'sent' and delivery 'undelivered' would satisfy both tests,
 * and since being reached wins, the patient would vanish from a page whose
 * entire job is to list the people who still need contacting.
 *
 * What this deliberately does NOT consult is error_code: eight rows in this
 * journey carry 63049 and went on to send perfectly well, because Twilio
 * leaves the code behind on the row it reuses.
 */
export function isSuccessfulLog(log: FailureLog): boolean {
  if (isFailedLog(log)) return false;
  return (
    SUCCESS_STATUSES.has(lower(log.status)) ||
    SUCCESS_STATUSES.has(lower(log.delivery_status))
  );
}

/**
 * Throttling rather than a refusal: nothing is wrong with the message or the
 * recipient, the gateway was simply asked for too much at once.
 */
export function isRateLimited(log: FailureLog): boolean {
  const code = lower(log.error_code);
  return (
    code === "63018" ||
    code === "63038" ||
    /rate limit/i.test(String(log.error_message ?? ""))
  );
}

/** One person. Falls back to the row so an unlinked log is not merged with every other. */
export function personKeyOf(log: FailureLog): string {
  return log.patient_id ? `p:${log.patient_id}` : `log:${log.id}`;
}

const sentTime = (log: FailureLog): number => {
  const t = new Date(log.sent_at ?? "").getTime();
  return Number.isFinite(t) ? t : 0;
};

/**
 * The latest still-failing attempt per patient.
 *
 * Anyone with a successful row anywhere in the journey drops out entirely, even
 * if their failure came afterwards: a later failure on a patient who has
 * already received the message is a second send, not an unreached patient.
 */
export function unresolvedFailures(logs: FailureLog[]): FailureLog[] {
  const reached = new Set<string>();
  for (const log of logs)
    if (isSuccessfulLog(log)) reached.add(personKeyOf(log));

  const latest = new Map<string, FailureLog>();
  for (const log of logs) {
    if (!isFailedLog(log)) continue;
    const key = personKeyOf(log);
    if (reached.has(key)) continue;
    const held = latest.get(key);
    if (!held || sentTime(log) > sentTime(held)) latest.set(key, log);
  }
  return [...latest.values()];
}

export interface PlannedRetry {
  log: FailureLog;
  notBefore: Date;
}

/**
 * When each selected contact should be resent.
 *
 * Two rules combine. The window spreads the batch so 325 contacts do not all
 * go at once - that burst is what earned the refusal in the first place. Meta's
 * 24 hours then raises any slot that falls too early, which means the window is
 * a pace, never a permission: a contact who failed an hour ago goes tomorrow
 * however short the window is set.
 *
 * Ordered by when each contact becomes eligible, so the ones that have already
 * waited go first rather than being held behind a fresher failure.
 */
export function plannedSchedule(
  logs: FailureLog[],
  windowMs: number,
  now: Date = new Date(),
): PlannedRetry[] {
  if (logs.length === 0) return [];
  const ordered = [...logs].sort(
    (a, b) =>
      earliestRetryAt(a.sent_at, now).getTime() -
      earliestRetryAt(b.sent_at, now).getTime(),
  );
  const slots = spreadSchedule(now, ordered.length, windowMs);
  return ordered.map((log, i) => ({
    log,
    notBefore: new Date(
      Math.max(slots[i].getTime(), earliestRetryAt(log.sent_at, now).getTime()),
    ),
  }));
}
