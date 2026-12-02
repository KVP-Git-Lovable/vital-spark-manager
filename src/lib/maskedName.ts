/**
 * A patient's name, shortened for a screen another patient is looking at.
 *
 * "Harshitha Shetty" becomes "Ha****". The clinic asked for this so a
 * prospective patient can be shown somebody's results without being shown who
 * they are.
 *
 * Two decisions worth keeping:
 *
 * - The stars are a FIXED length. Padding them to the real length would hand a
 *   reader the name's length for free, and in a clinic where patients know one
 *   another "Ha" plus fifteen characters is a smaller set of people than "Ha".
 * - Only the first name is touched. The surname is dropped entirely rather
 *   than initialled: in Mangalore a surname is often the most identifying part
 *   of a name - Shetty, Kamath, Nayak, Pai all map to small communities - so
 *   "Ha**** S." would give away more than it hides.
 */

/** How many stars follow the kept letters, whatever the real length. */
const STARS = "****";

/** How many leading letters survive. */
const KEPT = 2;

export function maskedName(name: unknown): string {
  if (typeof name !== "string") return STARS;

  // Only the first word. Array.from, not slice: a name in Kannada or Devanagari
  // is not one code unit per character, and slicing would cut a letter in half.
  const first = name.trim().split(/\s+/)[0] ?? "";
  // No guard for an empty name: slicing nothing yields nothing, and nothing
  // plus the stars is already the right answer. A guard here looked careful
  // and was dead code - mutation testing caught it doing nothing.
  return Array.from(first).slice(0, KEPT).join("") + STARS;
}
