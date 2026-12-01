import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Progress } from "@/components/ui/progress";
import {
  areaLabel, areaRank, dueOvernight, measureLabel, photoDayCount, progressLabel,
  type SkinProgressRow,
} from "@/lib/skinProgress";

/**
 * The AI's improvement figures, on the patient's own record.
 *
 * Above the photo grid, grouped by body area. The grouping is the whole
 * point: a patient is often treated for two things at once - a facial and a
 * hair treatment - and a single percentage with nothing to say which it
 * measured answered neither question. The clinic's words were "either hair
 * scalp, or the previous some treatment he has done for face, where is that
 * progress".
 *
 * It reports the AREA, not the service. There is no link in the records from
 * a photograph to a treatment - no photo carries a procedure id and only 6%
 * carry an appointment - so the area the model can see in the pictures is the
 * honest unit, and the card says so in those terms rather than naming a
 * treatment it cannot know.
 *
 * A pair the AI would not vouch for prints its reason instead of a figure.
 * "Not comparable - the earlier visit documents facial skin, the later one
 * scalp hair thinning" tells a clinician something true, where a 0% would be
 * a lie about the same photographs.
 *
 * Nothing renders at all until the runner has reached this patient.
 */

/** A date column value ("2026-11-30") as the clinic writes it. */
function day(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return format(parseISO(value), "d MMM yyyy");
  } catch {
    return null;
  }
}

function Figure({ row }: { row: SkinProgressRow }) {
  const span = [day(row.before_day), day(row.after_day)].filter(Boolean).join(" → ");
  const pct = row.comparable ? Number(row.improvement) : null;
  const value = pct !== null && Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null;

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-1 py-1.5 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] sm:items-center">
      <span className="text-xs text-muted-foreground">{measureLabel(row.measure)}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className={row.comparable
            ? "text-base font-semibold tabular-nums text-foreground"
            : "text-sm italic text-muted-foreground"}>
            {progressLabel(row)}
          </span>
          {span && <span className="text-[11px] text-muted-foreground">{span}</span>}
        </div>
        {/* Only where there is a real figure: a bar at zero would read as
            "no change measured" on a pair nobody could measure. */}
        {value !== null && (
          <Progress value={value} className="mt-1.5 h-1.5 max-w-xs" aria-label={`${value}% improvement`} />
        )}
      </div>
    </div>
  );
}

function Shell({ computed, children }: { computed?: string | null; children: React.ReactNode }) {
  return (
    <div className="mb-4 overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-primary/[0.04] px-4 py-2.5">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
          AI skin progress
        </span>
        {computed && (
          <span className="text-[11px] text-muted-foreground">
            computed {format(new Date(computed), "d MMM yyyy")}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

export function SkinProgressStrip({
  patientId, photos,
}: {
  patientId: string;
  /** The patient's photographs, which the Photos tab has already fetched.
   *  Used only to work out whether there is anything to measure yet. */
  photos?: { taken_at?: string | null }[];
}) {
  const { data: rows = [] } = useQuery({
    queryKey: ["skin-progress", patientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("skin_progress")
        .select("measure,improvement,comparable,not_comparable_reason,computed_at,area_key,matched_area,before_day,after_day")
        .eq("patient_id", patientId);
      if (error) throw error;
      return (data ?? []) as SkinProgressRow[];
    },
    enabled: !!patientId,
  });

  // Nothing measured yet. Saying so is the point: rendering nothing left the
  // clinic asking twice where the feature had gone.
  if (rows.length === 0) {
    const visits = photoDayCount(photos);
    if (visits === 0) return null;

    return (
      <Shell>
        <div className="px-4 py-3">
          {visits >= 2 ? (
            <>
              <p className="text-sm font-medium">Not measured yet</p>
              {/* "Overnight" is only true for a patient photographed TODAY -
                  the nightly job is scoped to the day's visits. Saying it to
                  everybody had the clinic expecting a figure next morning
                  for a patient last seen in March. */}
              <p className="mt-0.5 text-xs text-muted-foreground">
                This patient has photographs from {visits} visits.{" "}
                {dueOvernight(photos)
                  ? "A figure is calculated tonight."
                  : "A figure is calculated the night after this patient's next visit."}
              </p>
            </>
          ) : (
            <>
              {/* Not pending - never going to happen until they come back.
                  3,015 of the 5,969 patients with photographs are here, and
                  a doctor should not be left waiting for a number that
                  cannot exist. */}
              <p className="text-sm font-medium">Nothing to compare yet</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                All of this patient's photographs are from one visit. A figure needs photographs
                from a second visit to compare against.
              </p>
            </>
          )}
        </div>
      </Shell>
    );
  }

  // Refusals are separated BEFORE grouping. A refusal carries area_key
  // 'other', so grouping it with the figures filed it under a heading
  // reading "Other areas" - which looks like an anatomical region with its
  // number missing, rather than "these two visits could not be compared".
  // That is what the clinic was looking at when they asked why some patients
  // show nothing.
  const measureRank = (m: string) => (m === "since_last" ? 1 : 0);
  const byMeasure = (a: SkinProgressRow, b: SkinProgressRow) =>
    measureRank(a.measure) - measureRank(b.measure);

  const scored = rows.filter((r) => r.comparable);
  const unmeasured = rows.filter((r) => !r.comparable).sort(byMeasure);

  // One block per area, each holding its measures. Overall before since-last,
  // which is the order a clinician reads them.
  const groups = new Map<string, SkinProgressRow[]>();
  for (const row of scored) {
    const key = String(row.area_key ?? "other").trim().toLowerCase() || "other";
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const ordered = [...groups.entries()]
    .sort(([a], [b]) => areaRank(a) - areaRank(b))
    .map(([key, list]) => ({
      key,
      // The model's own words, where it gave any for this area.
      detail: list.find((r) => r.matched_area)?.matched_area ?? null,
      rows: [...list].sort(byMeasure),
    }));

  const computed = rows.find((r) => r.computed_at)?.computed_at;

  return (
    <Shell computed={computed}>
      <div className="divide-y">
        {ordered.map((group) => (
          <div key={group.key} className="px-4 py-2.5">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-primary">
                {areaLabel(group.key)}
              </span>
              {group.detail && (
                <span className="text-xs text-muted-foreground">{group.detail}</span>
              )}
            </p>
            <div className="mt-0.5 divide-y divide-dashed">
              {group.rows.map((row) => <Figure key={`${row.measure}-${row.area_key}`} row={row} />)}
            </div>
          </div>
        ))}

        {unmeasured.length > 0 && (
          <div className="px-4 py-2.5">
            {/* Not an area. What the AI looked at and would not score, with
                the reason it gave - which tells a clinician something true,
                where a 0% would be a lie about the same photographs. */}
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Could not compare
            </p>
            <div className="mt-0.5 divide-y divide-dashed">
              {unmeasured.map((row) => <Figure key={`refused-${row.measure}`} row={row} />)}
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
