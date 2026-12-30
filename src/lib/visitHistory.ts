/**
 * History/Examination details, as recorded at one visit.
 *
 * It used to live only on the patient. The prescription form read
 * patients.medical_history into the box and wrote it straight back on save, so
 * whatever was typed at one visit was waiting in the box at the next one, and
 * reopening an old prescription showed today's text rather than what was found
 * that day. The original was overwritten, not kept.
 *
 * Now each procedure carries its own copy, and three states are distinguished
 * rather than two:
 *
 *   null  - this visit was written up before per-visit history existed. There
 *           is nothing of its own to show, so the patient's standing value
 *           stands in; otherwise every prescription in the archive would open
 *           with an empty History box and look like lost data.
 *   ""    - the clinician left it blank at this visit, deliberately. Blank is
 *           the answer, and the patient's value must NOT stand in.
 *   text  - what was found at this visit.
 *
 * That is why a save always writes a string. Writing null for an empty box
 * would make "left blank today" indistinguishable from "recorded before the
 * change", and the old text would reappear.
 *
 * patients.medical_history is still written on save and still holds the
 * standing history, so the patient record and the published build are
 * unaffected.
 */

/** What the History box should show for a procedure that already exists. */
export function visitHistory(
  procedureValue: string | null | undefined,
  patientValue: string | null | undefined,
): string {
  // Only null/undefined falls back. An empty string is an answer.
  if (procedureValue === null || procedureValue === undefined)
    return patientValue || "";
  return procedureValue;
}

/**
 * What to write to procedures.medical_history. Always a string, never null,
 * so a box left empty today stays empty tomorrow.
 */
export function historyForSave(value: string | null | undefined): string {
  return value ?? "";
}

/**
 * What a brand-new prescription starts with: nothing.
 *
 * This is the fix the clinic asked for. The patient's standing history is
 * deliberately not consulted - it is still one click away on the patient
 * record, but it no longer arrives pre-typed in a box that is meant to
 * describe today.
 */
export function newVisitHistory(): string {
  return "";
}
