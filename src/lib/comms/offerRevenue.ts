/**
 * How much of an invoice belongs to what a journey was actually selling.
 *
 * The Revenue Generated tile used to add up every paid invoice from anyone the
 * journey had messaged. For the birthday campaign that read 4,390 rupees, and
 * not one rupee of it was the Hydrafacial being offered: it was a consultation
 * with one doctor, and a consultation plus a hirsutism treatment with another,
 * both paid the same afternoon the message went out. The figure was true and
 * it answered the wrong question - "what did these patients pay us afterwards"
 * rather than "what did this campaign sell".
 *
 * So a journey now says which services it is offering, and only those lines
 * count. An invoice for a consultation and a Hydrafacial contributes the
 * Hydrafacial, not the consultation.
 *
 * ── Part-paid invoices ──
 *
 * An invoice can be paid in part, so the offer's lines are scaled by the share
 * of the bill that was actually settled. Half-paid bill, half the offer line.
 * Counting the whole line on a part payment would overstate the campaign, and
 * overstating is the thing this file exists to stop.
 */

export interface InvoiceLine {
  service_id?: string | null;
  price?: number | string | null;
  qty?: number | string | null;
  kind?: string | null;
}

export interface OfferInvoice {
  paid_amount?: number | string | null;
  total_amount?: number | string | null;
  line_items?: unknown;
}

const num = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return Number.isFinite(n) ? n : 0;
};

/** The invoice's line items, when it has any that can be read. */
export function linesOf(invoice: OfferInvoice): InvoiceLine[] {
  const raw = invoice.line_items;
  if (!Array.isArray(raw)) return [];
  return raw.filter((l): l is InvoiceLine => !!l && typeof l === "object");
}

/** What one line is worth: unit price times quantity, quantity defaulting to 1. */
export function lineValue(line: InvoiceLine): number {
  const price = num(line.price);
  const qty = line.qty === undefined || line.qty === null ? 1 : num(line.qty);
  return price * (qty || 1);
}

/**
 * The paid rupees on this invoice that belong to the offer.
 *
 * Zero when the invoice has no line for any offer service - which is the whole
 * point, and will be the answer far more often than the old figure suggested.
 */
export function offerRevenueOf(
  invoice: OfferInvoice,
  offerServiceIds: Iterable<string>,
): number {
  const wanted = new Set([...offerServiceIds].filter(Boolean));
  if (wanted.size === 0) return 0;

  const lines = linesOf(invoice);
  if (lines.length === 0) return 0;

  const offerValue = lines
    .filter((l) => l.service_id && wanted.has(String(l.service_id)))
    .reduce((sum, l) => sum + lineValue(l), 0);
  if (offerValue <= 0) return 0;

  const paid = num(invoice.paid_amount);
  if (paid <= 0) return 0;

  // The bill's own total where it has one, otherwise what its lines add up to.
  const billed =
    num(invoice.total_amount) || lines.reduce((s, l) => s + lineValue(l), 0);
  if (billed <= 0) return Math.min(offerValue, paid);

  const share = Math.min(1, Math.max(0, paid / billed));
  return Math.round(offerValue * share * 100) / 100;
}
