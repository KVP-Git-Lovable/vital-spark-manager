/**
 * Which invoices still need a patient's name looked up.
 *
 * `invoices.patient_name` is written at creation and never recomputed, so the
 * Billing list reads it straight off the row. The lookup below is only a
 * fallback for rows saved without one.
 *
 * It used to be served by reading the WHOLE patients table - 28,178 rows,
 * about thirty sequential requests - on every visit to Billing. Not one of the
 * clinic's 49,342 invoices has a blank name, so the page waited on thirty
 * requests to build a map it never read once.
 *
 * Asking for exactly the ids that need it costs nothing today and still
 * resolves a row saved without a name tomorrow.
 */
export interface InvoiceNameRow {
  patient_id?: string | null;
  patient_name?: string | null;
}

/**
 * The patient ids whose invoice carries no usable name.
 *
 * Sorted and de-duplicated so the result is a stable react-query key: an
 * unstable one would refetch on every render, which is the fault this is
 * meant to remove rather than reintroduce.
 */
export function patientIdsNeedingName(invoices: InvoiceNameRow[] | null | undefined): string[] {
  const ids = new Set<string>();
  for (const invoice of invoices ?? []) {
    const id = String(invoice?.patient_id ?? "").trim();
    if (!id) continue;
    // Whitespace counts as missing: a name of spaces renders as a blank cell
    // and is exactly the case the fallback exists for.
    if (String(invoice?.patient_name ?? "").trim()) continue;
    ids.add(id);
  }
  return [...ids].sort();
}
