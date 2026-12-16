// Twin of supabase/functions/_shared/comms-journey-retry.ts - the two files are
// byte-identical and a parity test fails the build if they drift. Keep this one
// free of imports, because the Deno copy cannot resolve "@/".
//
// ── What Meta's 63049 actually is ──
//
// Not a wrong number, and not a block on the clinic. 63049 is Meta's per-user
// marketing cap: a limit on how many marketing templates ONE PERSON receives in
// a period, counted across every business that messages them. The clinic's
// birthday campaign lost 325 patients to it in a single afternoon.
//
// It clears by itself. Meta asks for a 24-hour wait before resending, and a
// retry inside that window does more than fail - it can restart the person's
// block for another day. So the whole point of this file is to make the app
// WAIT, including when somebody is impatiently clicking a button.
//
// Attempts therefore go 24h, then 48h, then 72h, and stop after three.

/** Meta's minimum wait after a refusal. Nothing may be sent inside this. */
export const RETRY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** Gap before attempt 1, 2 and 3, measured from the failure that preceded it. */
export const RETRY_DELAYS_MS = [24, 48, 72].map((h) => h * 60 * 60 * 1000);

export const MAX_RETRY_ATTEMPTS = RETRY_DELAYS_MS.length;

/**
 * Spread applied to each computed attempt time.
 *
 * Without it, 325 contacts that failed in the same batch would come due in the
 * same minute 24 hours later, which is precisely the burst that earned the
 * refusal. The jitter is two-sided, and the cooldown floor below keeps the
 * minus half from ever landing inside Meta's 24 hours.
 */
export const RETRY_JITTER_MS = 2 * 60 * 60 * 1000;

/** Codes worth retrying once the cooldown has passed. */
export const SCHEDULABLE_CODES = new Set(["63049"]);

/**
 * Codes that must never be retried, whatever the attempt count says.
 *
 * 63050 and 21610 both mean the person asked to stop hearing from the business.
 * Resending to them is not a delivery problem to solve; it is the one thing the
 * clinic must not do.
 */
export const NEVER_RETRY_CODES = new Set(["63050", "21610"]);

/** Marks a resend the gateway throttled, which is not a refusal by Meta. */
export const RATE_LIMITED = "rate_limited";

/** How long to stand off after being throttled, by how often it has happened. */
export const RATE_LIMIT_BACKOFF_MS = [2, 5, 10, 20].map((m) => m * 60 * 1000);

type Instant = Date | string | number | null | undefined;

const toMs = (value: Instant): number =>
  value == null ? NaN : new Date(value).getTime();

/**
 * Did this send fail because the gateway was busy, rather than because Meta
 * refused the message?
 *
 * Worth separating: a throttled resend says nothing about the recipient, so
 * burning one of their three attempts on it would be wrong.
 */
export function isRateLimitFailure(
  code: string | null | undefined,
  message: string | null | undefined,
): boolean {
  const asText = String(code ?? "");
  if (asText === "429" || asText === "63018" || asText === "63038") return true;
  return /rate limit|too many requests/i.test(String(message ?? ""));
}

/** The gap before attempt `attempt` (1-based), clamped to the ladder's ends. */
export function retryDelayMs(attempt: number): number {
  const index =
    Math.min(Math.max(Math.trunc(attempt), 1), MAX_RETRY_ATTEMPTS) - 1;
  return RETRY_DELAYS_MS[index];
}

/**
 * The earliest moment Meta permits a resend: 24 hours after the failure, and
 * never in the past.
 *
 * An unreadable or missing failure time falls back to `now` rather than to the
 * epoch - the alternative would compute a cooldown that expired in 1970 and
 * wave the send straight through, which is the one answer that must never come
 * out of a function whose job is to enforce a wait.
 */
export function earliestRetryAt(
  lastFailedAt: Instant,
  now: Date = new Date(),
): Date {
  const failed = toMs(lastFailedAt);
  const earliest = Number.isFinite(failed)
    ? failed + RETRY_COOLDOWN_MS
    : now.getTime();
  return new Date(Math.max(earliest, now.getTime()));
}

/** True while a resend is still inside Meta's 24 hours and would likely fail again. */
export function inCooldown(
  lastFailedAt: Instant,
  now: Date = new Date(),
): boolean {
  const failed = toMs(lastFailedAt);
  return Number.isFinite(failed) && now.getTime() - failed < RETRY_COOLDOWN_MS;
}

/**
 * Evenly spaced moments for `count` sends across `windowMs`, starting at `startAt`.
 *
 * The caller still raises each one to that contact's own cooldown, so this sets
 * the pace rather than the permission.
 */
export function spreadSchedule(
  startAt: Date,
  count: number,
  windowMs: number,
): Date[] {
  if (count <= 0) return [];
  const step = count > 1 ? Math.max(0, windowMs) / (count - 1) : 0;
  return Array.from(
    { length: count },
    (_, i) => new Date(startAt.getTime() + Math.round(i * step)),
  );
}

/**
 * When the next attempt may run, or null when the ladder is exhausted.
 *
 * A throttled resend (`kind` = RATE_LIMITED) comes back in minutes and does not
 * advance the attempt number - the caller reschedules the SAME attempt. This is
 * a deliberate difference from a Meta refusal, which does advance it: being
 * throttled is the clinic's own gateway being busy, and charging the patient's
 * limited attempts for it would strand people who were never refused at all.
 */
export function nextAttemptAt(
  attempt: number,
  failedAt: Date,
  random: () => number = Math.random,
  kind: string | null = null,
): Date | null {
  if (kind === RATE_LIMITED) {
    const index =
      Math.min(Math.max(Math.trunc(attempt), 1), RATE_LIMIT_BACKOFF_MS.length) -
      1;
    return new Date(failedAt.getTime() + RATE_LIMIT_BACKOFF_MS[index]);
  }
  if (attempt >= MAX_RETRY_ATTEMPTS) return null;
  const jitter = (random() * 2 - 1) * RETRY_JITTER_MS;
  // The cooldown floor is what keeps negative jitter legal.
  const delay = Math.max(RETRY_COOLDOWN_MS, retryDelayMs(attempt + 1) + jitter);
  return new Date(failedAt.getTime() + delay);
}

export type RetryOutcome = "sent" | "retry" | "cancelled" | "failed";

export interface RetryResult {
  /** The gateway accepted the message. */
  accepted?: boolean;
  /** There was nothing left to send - already delivered, or the log row is gone. */
  skipped?: boolean;
  errorCode?: string | null;
  errorMessage?: string | null;
}

/**
 * What the runner should do with a row, given how its resend went.
 *
 * "cancelled" and "failed" both stop, but they are not the same thing and the
 * page shows them differently: cancelled means there was no reason to continue
 * (delivered already, or the person opted out), failed means the attempt was
 * refused for a reason the ladder cannot fix.
 */
export function classifyRetryOutcome(
  result: RetryResult,
  kind: string | null = null,
): RetryOutcome {
  if (result.accepted) return "sent";
  if (result.skipped) return "cancelled";

  const code = String(result.errorCode ?? "");
  // Checked before anything else: an opt-out outranks every retry rule here.
  if (NEVER_RETRY_CODES.has(code)) return "cancelled";
  if (isRateLimitFailure(code, result.errorMessage)) return "retry";
  // A row already on the short throttle ladder that then draws a real refusal
  // stops, rather than quietly migrating onto the 24-hour ladder.
  if (kind === RATE_LIMITED) return "failed";
  if (SCHEDULABLE_CODES.has(code)) return "retry";
  return "failed";
}
