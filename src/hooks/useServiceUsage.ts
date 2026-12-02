import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  sameServiceName, lineItemsForService, lineItemsTotal,
  type ServiceUsageRow, type ServiceLineItem,
} from "@/lib/serviceUsage";

/**
 * Who had this service - the one answer, shared by every panel that asks.
 *
 * Lifted out of ServiceUsagePanel so the Patient Recommendation tab could read
 * it too. A hook exported beside components also trips react-refresh, and the
 * rule is right: this is shared data access, not a component, and a second
 * differently worded query would be free to disagree with the Reports tab
 * sitting next to it.
 *
 * The row count for a single service is in the hundreds, so callers narrow the
 * rows already in memory rather than going back to the database.
 */

/** PostgREST has a URL length to respect, so id lists go over in batches. */
const CHUNK = 300;
const chunked = <T,>(items: T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

interface AppointmentRow {
  id: string;
  patient_id: string | null;
  patient_name: string | null;
  start_time: string;
  staff_id: string | null;
  doctor_name: string | null;
}

async function fetchServiceUsage(serviceId: string, serviceName: string): Promise<ServiceUsageRow[]> {
  const needle = serviceName.trim();
  if (!needle) return [];
  const service = { id: serviceId, name: needle };
  const columns = "id, patient_id, patient_name, start_time, staff_id, doctor_name";
  const columnsWithService = `${columns}, service`;

  // Three links, because no one of them is enough. HYDRADELUXE has 676
  // procedures carrying its id against 468 appointments carrying its name,
  // and those are not the same visits.
  //
  // The database is asked for a CONTAINS match and the exact comparison is
  // made here: names were migrated with stray case and trailing spaces
  // ("EXION "), which an equality filter would miss, and sameServiceName is
  // the one place that comparison is defined.
  const [byName, viaServiceId, byProcedureName] = await Promise.all([
    supabase.from("appointments").select(columnsWithService).ilike("service", `%${needle}%`).limit(2000),
    supabase.from("procedure_services").select("procedure_id").eq("service_id", serviceId),
    supabase.from("procedures").select("appointment_id, service_name").ilike("service_name", `%${needle}%`).limit(2000),
  ]);
  if (byName.error) throw byName.error;
  if (viaServiceId.error) throw viaServiceId.error;
  if (byProcedureName.error) throw byProcedureName.error;

  const appointments = new Map<string, AppointmentRow>();
  for (const row of (byName.data ?? []) as unknown as (AppointmentRow & { service: string | null })[]) {
    // CONTAINS was only to get the candidates out of the database. "%EXION%"
    // also matches EXION MNRF, which is a different service entirely.
    if (sameServiceName(row.service, needle)) appointments.set(row.id, row);
  }

  const extraIds = new Set<string>();
  for (const row of (byProcedureName.data ?? []) as { appointment_id: string | null; service_name: string | null }[]) {
    if (row.appointment_id && sameServiceName(row.service_name, needle)) extraIds.add(row.appointment_id);
  }

  const procedureIds = (viaServiceId.data ?? []).map((r) => (r as { procedure_id: string }).procedure_id).filter(Boolean);
  for (const batch of chunked(procedureIds)) {
    const { data, error } = await supabase.from("procedures").select("appointment_id").in("id", batch);
    if (error) throw error;
    for (const row of (data ?? []) as { appointment_id: string | null }[]) {
      if (row.appointment_id) extraIds.add(row.appointment_id);
    }
  }

  // Appointments reached through a procedure still need their own row.
  const missing = [...extraIds].filter((id) => !appointments.has(id));
  for (const batch of chunked(missing)) {
    const { data, error } = await supabase.from("appointments").select(columns).in("id", batch);
    if (error) throw error;
    for (const row of (data ?? []) as unknown as AppointmentRow[]) appointments.set(row.id, row);
  }

  const ids = [...appointments.keys()];
  if (ids.length === 0) return [];

  // What this service was billed at, and what the visit was rated.
  const billed = new Map<string, number>();
  const rated = new Map<string, number>();
  for (const batch of chunked(ids)) {
    const [invoices, feedback] = await Promise.all([
      supabase.from("invoices").select("appointment_id, line_items").in("appointment_id", batch),
      supabase.from("patient_feedback").select("appointment_id, service_rating").in("appointment_id", batch),
    ]);
    if (invoices.error) throw invoices.error;
    if (feedback.error) throw feedback.error;

    for (const inv of (invoices.data ?? []) as { appointment_id: string | null; line_items: unknown }[]) {
      if (!inv.appointment_id) continue;
      const lines = lineItemsForService(inv.line_items as ServiceLineItem[] | null, service);
      if (lines.length === 0) continue;
      billed.set(inv.appointment_id, (billed.get(inv.appointment_id) ?? 0) + lineItemsTotal(lines));
    }
    for (const fb of (feedback.data ?? []) as { appointment_id: string | null; service_rating: number | null }[]) {
      if (fb.appointment_id && fb.service_rating != null && !rated.has(fb.appointment_id)) {
        rated.set(fb.appointment_id, fb.service_rating);
      }
    }
  }

  return [...appointments.values()]
    .map((a) => ({
      appointmentId: a.id,
      patientId: a.patient_id,
      patientName: a.patient_name,
      startTime: a.start_time,
      doctorId: a.staff_id,
      doctorName: a.doctor_name,
      value: billed.has(a.id) ? billed.get(a.id)! : null,
      rating: rated.has(a.id) ? rated.get(a.id)! : null,
    }))
    .sort((x, y) => (y.startTime ?? "").localeCompare(x.startTime ?? ""));
}

export function useServiceUsage(serviceId: string | null, serviceName: string | null | undefined, enabled: boolean) {
  return useQuery({
    // Keyed on the service alone: the filters narrow what is already here, so
    // changing one must not send the screen back to the database.
    queryKey: ["service-usage", serviceId, (serviceName ?? "").trim()],
    queryFn: () => fetchServiceUsage(serviceId!, serviceName!),
    enabled: enabled && !!serviceId && !!(serviceName ?? "").trim(),
  });
}
