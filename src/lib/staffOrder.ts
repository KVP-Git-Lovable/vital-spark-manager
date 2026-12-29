/**
 * The order the clinic wants its people listed in.
 *
 * A doctor dropdown in alphabetical order put Ashwini first and Vindhya -
 * who owns the clinic - third. The clinic asked for its own hierarchy:
 * Vindhya, Punya, Ashwini, Swati.
 *
 * It is a column on staff rather than a list in the code, so the clinic can
 * reorder its own people, and so adding a doctor does not need a deploy. The
 * hardcoded list on the portal landing page is a marketing page and is left
 * alone; this is for the pickers staff actually work in.
 *
 * `display_order` is null for anyone not placed. Nulls sort LAST, so a new
 * joiner appears at the end of the list rather than silently jumping to the
 * top and pushing the clinic's order out of shape.
 */

/** Order by the clinic's own ranking, then by name for anyone unplaced. */
export const STAFF_ORDER_COLUMN = "display_order";

/** The comparator, for lists already in hand. */
export function byClinicOrder<T extends { display_order?: number | null; first_name?: string | null }>(
  a: T,
  b: T,
): number {
  const ao = a.display_order ?? Number.POSITIVE_INFINITY;
  const bo = b.display_order ?? Number.POSITIVE_INFINITY;
  if (ao !== bo) return ao - bo;
  return (a.first_name ?? "").localeCompare(b.first_name ?? "");
}
