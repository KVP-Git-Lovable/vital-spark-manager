import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/supabasePaginate";

/**
 * Every patient's name, for matching dictated speech against the register.
 *
 * ── Why this is fetched on demand and never on mount ──
 *
 * It is 28,178 rows. fetchAll pages at a thousand, so reading it is about
 * THIRTY sequential round trips - the exact shape supabasePaginate.ts warns
 * about: "a long line of sequential requests that looks to the user like the
 * page has hung."
 *
 * Three screens used to run it the moment they opened - the Appointments page,
 * the Billing page and the New Prescription dialog - and queries are held for
 * only a minute, so going back to any of them did it all again. That is what
 * the clinic reported as every module being slow every time, and the New
 * Prescription button worst of all.
 *
 * None of them needed it to draw anything. The appointments list renders from
 * the patient embedded in its own query; the prescription dialog's picker
 * (PatientCombobox) does its own server-side search and resolves the chosen
 * patient itself. The only thing that wants the whole register is the voice
 * matcher, which has to turn a spoken name into an id without sending 28,000
 * names to a model.
 *
 * So it is fetched when somebody actually dictates, through fetchQuery on the
 * shared key below: the first dictation pays for it, the rest of the session
 * is cached, and opening a screen costs nothing.
 */
export const PATIENTS_LOOKUP_KEY = ["patients-list"] as const;

export interface PatientLookupRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone?: string | null;
  source?: string | null;
  source_ad_details?: string | null;
  source_referral_doctor?: string | null;
}

/**
 * The columns the Appointments page's matcher wants; a superset of the
 * dialog's. One list, so the two screens share a cache entry rather than
 * fetching the register twice under keys that differ by a column.
 */
const LOOKUP_COLUMNS =
  "id, first_name, last_name, phone, source, source_ad_details, source_referral_doctor";

export async function fetchPatientsLookup(): Promise<PatientLookupRow[]> {
  return await fetchAll<PatientLookupRow>((from, to) =>
    supabase.from("patients").select(LOOKUP_COLUMNS).order("first_name").range(from, to),
  );
}

/**
 * Read it now, from cache when it is already there.
 *
 * fetchQuery, not refetch: it respects staleTime, so two dictations in the
 * same minute cost one read rather than two.
 */
export function loadPatientsLookup(queryClient: QueryClient): Promise<PatientLookupRow[]> {
  return queryClient.fetchQuery({
    queryKey: PATIENTS_LOOKUP_KEY,
    queryFn: fetchPatientsLookup,
  });
}
