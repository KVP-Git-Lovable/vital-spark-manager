/**
 * How a query string is written and read, app-wide.
 *
 * ── The bug this exists to prevent ──
 *
 * The clinic could not book an appointment. Clicking "Book Appointment" on a
 * patient landed on the appointments list with nothing open, and the address
 * bar read:
 *
 *   /appointments?new="1"&patient_id=a8939c43-11cd-4176-abaa-40503053a009
 *
 * `new="1"`, with literal double quotes. Appointments.tsx asks
 * `searchParams.get("new") === "1"` and got five characters back instead of
 * one, so the dialog never opened.
 *
 * TanStack Router's default serializer JSON-encodes any string value that
 * JSON.parse would accept, so that it comes back a string rather than a
 * number. "1" parses as 1, so it was quoted. The patient id does not parse,
 * so it was left alone - which is why one parameter in that URL was mangled
 * and the other was not.
 *
 * Nothing would have been wrong with that if the whole app spoke it. But this
 * app was written against react-router, where a search value is a plain
 * string, and `useSearchParams` in router-compat.tsx still reads the raw
 * search string. The producer spoke JSON and the consumer spoke
 * URLSearchParams. Six buttons were broken by it, identically: book an
 * appointment from a patient, raise an invoice from an appointment or a
 * procedure, book from either duplicate warning, and add a vendor.
 *
 * ── Why the fix is here rather than at the call sites ──
 *
 * Patching the six readers to accept quotes would have left `?new="1"` in the
 * address bar and done nothing for the seventh. Four entry points feed this -
 * useNavigate, useSearchParams' setter, Link and Navigate - so the honest
 * place is the one both ends share.
 *
 * Safe to apply globally because no route in src/routes defines
 * validateSearch: nothing in this app relies on typed or JSON-shaped search,
 * and every reader already treats a search value as a string.
 */

/** The search string as a flat record of strings, as URLSearchParams reads it. */
export function parseSearch(searchStr: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(searchStr ?? ""));
}

/**
 * The query string for a record, with every value written as it stands.
 *
 * Returns "" rather than "?" for an empty record, because a bare "?" left on
 * the end of every URL in the app is noise in the address bar and in history.
 */
export function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search ?? {})) {
    // Dropped, not written as the text "undefined"/"null" - which is what
    // String() would do, and what a reader would then have to filter out.
    if (value === undefined || value === null) continue;
    params.set(key, typeof value === "string" ? value : String(value));
  }
  const str = params.toString();
  return str ? `?${str}` : "";
}
