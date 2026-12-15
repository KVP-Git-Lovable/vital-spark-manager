// Pure run-state rules shared by the Journey worker and its regression tests.
export const MAX_RETRIES = 3;
export const RETRY_BACKOFF_MS = 5 * 60_000;

export function journeyRetryState(currentRetryCount: number, nowMs = Date.now()) {
  const retries = Math.max(0, currentRetryCount) + 1;
  const terminal = retries >= MAX_RETRIES;
  return {
    retries,
    terminal,
    nextActionAt: terminal ? null : new Date(nowMs + RETRY_BACKOFF_MS).toISOString(),
  };
}

/** A non-empty pass may have left another audience batch or an immediate next canvas node. */
export function shouldContinueJourneyRun(processed: number) {
  return processed > 0;
}
