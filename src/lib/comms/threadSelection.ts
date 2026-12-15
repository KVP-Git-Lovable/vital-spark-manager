/**
 * Which conversation the inbox should be showing.
 *
 * Normally the newest, and whatever the user last picked. The wrinkle is
 * arriving from somewhere that already knows which thread is wanted - a
 * delivery row on a patient's record carries the number with it - because the
 * list of conversations has not loaded yet when that arrival happens.
 *
 * Get the order wrong and the link silently opens the WRONG patient's
 * conversation: the fallback grabs the newest thread during the gap, the
 * wanted number arrives a moment later, and whoever clicked is now reading
 * somebody else's messages believing they are reading the one they asked for.
 * So the request is held until the list actually contains it, honoured once,
 * and then let go - a later re-render must not drag the user back out of a
 * thread they have since chosen themselves.
 */
export interface ThreadSelectionInput {
  /** The thread shown now, if any. */
  current: string | null;
  /** Phone numbers with a conversation, newest first. Empty while loading. */
  available: string[];
  /** The number we were sent to open, if we arrived from elsewhere. */
  wanted?: string | null;
  /** Whether `wanted` has already been acted on. */
  honoured: boolean;
}

export interface ThreadSelection {
  /** The thread to show, or null when there is nothing to show. */
  phone: string | null;
  /** Whether `wanted` is now spent. */
  honoured: boolean;
  /** True when nothing should change yet - the list is still loading. */
  wait: boolean;
}

export function nextThreadSelection({
  current,
  available,
  wanted,
  honoured,
}: ThreadSelectionInput): ThreadSelection {
  if (!honoured && wanted) {
    if (available.includes(wanted)) {
      return { phone: wanted, honoured: true, wait: false };
    }
    // Still loading. Hold, rather than fall through to the newest thread and
    // then jump - a jump is how somebody ends up reading the wrong chat.
    if (available.length === 0) {
      return { phone: current, honoured: false, wait: true };
    }
    // Loaded, and that number has no conversation at all. Stop waiting.
    honoured = true;
  }

  if (current && available.includes(current)) {
    return { phone: current, honoured, wait: false };
  }
  return { phone: available[0] ?? null, honoured, wait: false };
}
