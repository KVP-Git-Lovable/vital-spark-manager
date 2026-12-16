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
 * ── Why a line is matched by name as well as by id ──
 *
 * Because more than half of this clinic's bill lines carry no service_id at
 * all: 1,623 of 3,031 in the last ninety days. Picking a service from the
 * Service Master dropdown sets one, but typing the name over it clears it
 * again, and that is how Hydrafacials are actually billed here - all 33 sold
 * in the last 45 days have a null service_id.
 *
 * Matching on the id alone would therefore have made this tile read zero
 * forever, which is worse than the figure it replaced: an over-count at least
 * looks wrong, whereas a silent zero reads as "nobody redeemed it".
 *
 * The rule is the one already used by lineItemsForService in serviceUsage.ts:
 * an id, where present, is decisive and a differing name does not override it,
 * because the id was recorded by the app and the name is free text somebody
 * may since have edited. Only a line with NO id falls back to its name.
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
  name?: string | null;
  price?: number | string | null;
  qty?: number | string | null;
  kind?: string | null;
}

/** One service a journey is offering. The name is needed - see the note above. */
export interface OfferService {
  id: string;
  name?: string | null;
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

const normalName = (value: unknown): string =>
  String(value ?? "")
    .trim()
    .toLowerCase();

/**
 * Is this bill line one of the offer's services?
 *
 * An id decides it on its own. Only an unlinked line is judged on its name.
 */
export function lineIsOffer(
  line: InvoiceLine,
  offer: { ids: Set<string>; names: Set<string> },
): boolean {
  const id = String(line.service_id ?? "").trim();
  if (id) return offer.ids.has(id);
  const name = normalName(line.name);
  // The length check is unreachable via offerIndex, which never indexes a
  // blank name. It is kept for a hand-built index: without it, two blanks
  // would match and every unnamed line on the bill would count as the offer.
  return name.length > 0 && offer.names.has(name);
}

/** The ids and names to match against, from what the journey says it offers. */
export function offerIndex(services: Iterable<OfferService>): {
  ids: Set<string>;
  names: Set<string>;
} {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const service of services) {
    if (service?.id) ids.add(String(service.id).trim());
    const name = normalName(service?.name);
    if (name) names.add(name);
  }
  return { ids, names };
}

/**
 * The paid rupees on this invoice that belong to the offer.
 *
 * Zero when the invoice has no line for any offer service - which is the whole
 * point, and will be the answer far more often than the old figure suggested.
 */
export function offerRevenueOf(
  invoice: OfferInvoice,
  offerServices: Iterable<OfferService>,
): number {
  const offer = offerIndex(offerServices);
  if (offer.ids.size === 0 && offer.names.size === 0) return 0;

  const lines = linesOf(invoice);
  if (lines.length === 0) return 0;

  const offerValue = lines
    .filter((l) => lineIsOffer(l, offer))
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
