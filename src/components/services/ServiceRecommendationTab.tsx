import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { format, parseISO } from "date-fns";
import { Quote, Sparkles, Star, TrendingUp, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useServiceUsage } from "@/hooks/useServiceUsage";
import {
  summariseRecommendation, visitSpan, type ServiceRecommendation, type TopPatient,
} from "@/lib/serviceRecommendation";
import {
  publishedTestimonials, statementPreview, TESTIMONIAL_PREVIEW, type Testimonial,
} from "@/lib/testimonials";

/**
 * What a service can show a prospective patient.
 *
 * Three figures and two galleries, and the reason this file is careful rather
 * than clever is that everything on it is the sort of thing a clinic quotes
 * out loud. Each number therefore carries what it rests on:
 *
 * - The improvement figure is the improvement of PATIENTS WHO HAVE HAD this
 *   service, not improvement caused by it. No photograph in this clinic is
 *   linked to a treatment, so attribution is not available and the panel does
 *   not pretend otherwise. It says "patients who have had this" and prints the
 *   number of them underneath.
 * - The rating is withheld entirely below the clinic's own thresholds rather
 *   than shown small, because an average over two responses is noise.
 * - The patient photographs are blurred. Be clear what that is worth: the blur
 *   is a CSS filter over an image in a PUBLIC storage bucket, so the original
 *   is reachable by anyone holding the URL. It is a courtesy on a staff-only
 *   screen, not anonymisation.
 */

const AVATAR_TINTS = [
  "bg-primary/10 text-primary",
  "bg-info/10 text-info",
  "bg-success/10 text-success",
  "bg-gold/10 text-gold",
  "bg-emerald/10 text-emerald",
];

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

const day = (value: string | null) => {
  if (!value) return null;
  try { return format(parseISO(value), "MMM yyyy"); } catch { return null; }
};

/** One headline figure. */
function Figure({
  icon: Icon, label, value, caption, tint = "bg-primary/10 text-primary", delay = 0,
}: {
  icon: typeof Users; label: string; value: React.ReactNode; caption?: React.ReactNode;
  tint?: string; delay?: number;
}) {
  const reduced = useReducedMotion();
  const rise = reduced ? {} : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 } };
  return (
    <motion.div {...rise} transition={{ duration: 0.3, ease: "easeOut", delay: reduced ? 0 : delay }}
      className="stat-card flex min-w-0 items-start gap-3 p-4">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tint}`}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="font-display text-2xl font-semibold tabular-nums leading-tight">{value}</p>
        {caption && <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{caption}</p>}
      </div>
    </motion.div>
  );
}

/** The blurred photograph, or initials when there is none. */
function PatientMark({ patient, photoUrl, tint }: { patient: TopPatient; photoUrl: string | null; tint: string }) {
  const [failed, setFailed] = useState(false);
  if (photoUrl && !failed) {
    return (
      <span className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-xl ring-1 ring-border">
        {/* A courtesy, not anonymisation - see the note at the top of this
            file. The scale stops the blur showing the card's background
            through the softened edges of the photograph. */}
        <img
          src={photoUrl} alt="" aria-hidden onError={() => setFailed(true)}
          className="h-full w-full scale-110 object-cover blur-[6px]"
        />
        <span className="absolute inset-0 bg-foreground/5" />
      </span>
    );
  }
  return (
    <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl font-display text-lg font-semibold ring-1 ring-border ${tint}`}>
      {initials(patient.patientName)}
    </span>
  );
}

function PatientCard({ patient, photoUrl, rank }: { patient: TopPatient; photoUrl: string | null; rank: number }) {
  const reduced = useReducedMotion();
  const rise = reduced ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };
  const span = visitSpan(patient.firstVisit, patient.lastVisit);
  const tint = AVATAR_TINTS[rank % AVATAR_TINTS.length];

  return (
    <motion.div {...rise} transition={{ duration: 0.3, ease: "easeOut", delay: reduced ? 0 : rank * 0.05 }}
      className="stat-card min-w-0 p-4">
      <div className="flex min-w-0 items-start gap-3">
        <PatientMark patient={patient} photoUrl={photoUrl} tint={tint} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{patient.patientName}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {patient.visits} visit{patient.visits === 1 ? "" : "s"}
            {span ? ` · ${span}` : ""}
            {day(patient.lastVisit) ? ` · last ${day(patient.lastVisit)}` : ""}
          </p>
          {patient.rating !== null && (
            <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
              <Star className="h-3 w-3 fill-gold text-gold" aria-hidden />
              <span className="tabular-nums">{patient.rating.toFixed(1)}</span> rated this visit
            </p>
          )}
        </div>
      </div>

      {patient.improvement !== null ? (
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-2">
            {/* The area, never the service. The model measured a body area;
                saying otherwise would attribute the change to this treatment,
                which nothing in the records supports. */}
            <span className="truncate text-[11px] text-muted-foreground">{patient.area ?? "measured area"}</span>
            <span className="font-display text-sm font-semibold tabular-nums text-primary">
              {Math.round(patient.improvement)}%
            </span>
          </div>
          <Progress value={Math.max(0, Math.min(100, patient.improvement))} className="mt-1.5 h-1.5"
            aria-label={`${Math.round(patient.improvement)}% improvement`} />
        </div>
      ) : (
        <p className="mt-3 text-[11px] italic text-muted-foreground">No skin measurement yet</p>
      )}
    </motion.div>
  );
}

function TestimonialCard({ testimonial, rank, onOpen }: {
  testimonial: Testimonial; rank: number; onOpen: () => void;
}) {
  const reduced = useReducedMotion();
  const rise = reduced ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };
  const short = statementPreview(testimonial.statement);
  const truncated = short !== testimonial.statement;

  return (
    <motion.div {...rise} transition={{ duration: 0.3, ease: "easeOut", delay: reduced ? 0 : rank * 0.05 }}
      className="stat-card flex min-w-0 flex-col p-4">
      <Quote className="h-4 w-4 shrink-0 text-primary/60" aria-hidden />
      <blockquote className="mt-2 flex-1 text-sm leading-relaxed [overflow-wrap:anywhere]">{short}</blockquote>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-medium text-muted-foreground">— {testimonial.patientName}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {testimonial.videoEmbedUrl && <Badge variant="secondary" className="text-[10px]">Video</Badge>}
          {(truncated || testimonial.videoEmbedUrl || testimonial.photoUrl) && (
            <Button variant="link" size="sm" className="h-auto p-0 text-[11px]" onClick={onOpen}>Read more</Button>
          )}
        </span>
      </div>
    </motion.div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        {title}
        {count !== undefined && <Badge variant="secondary">{count}</Badge>}
      </h3>
      {children}
    </section>
  );
}

function RatingFigure({ summary, delay }: { summary: ServiceRecommendation; delay: number }) {
  if (summary.ratingWithheld === "too_few") {
    return <Figure icon={Star} tint="bg-gold/10 text-gold" label="Average feedback" value="—" delay={delay}
      caption={summary.ratedCount
        ? `${summary.ratedCount} rating${summary.ratedCount === 1 ? "" : "s"} — too few to average`
        : "No rated visits yet"} />;
  }
  if (summary.ratingWithheld === "below_threshold") {
    return <Figure icon={Star} tint="bg-gold/10 text-gold" label="Average feedback" value="—" delay={delay}
      caption="Below the minimum set in Feedback Settings" />;
  }
  return <Figure icon={Star} tint="bg-gold/10 text-gold" label="Average feedback" delay={delay}
    value={<span>{summary.avgRating?.toFixed(1)}<span className="text-base font-normal text-muted-foreground">/5</span></span>}
    caption={`from ${summary.ratedCount} rated visit${summary.ratedCount === 1 ? "" : "s"}`} />;
}

export function ServiceRecommendationTab({ serviceId, serviceName }: { serviceId: string; serviceName: string }) {
  const [reading, setReading] = useState<Testimonial | null>(null);
  const [showAll, setShowAll] = useState(false);

  const { data: rows = [], isLoading } = useServiceUsage(serviceId, serviceName, true);

  const patientIds = useMemo(
    () => [...new Set(rows.map((r) => r.patientId).filter((id): id is string => !!id))],
    [rows]);

  // The clinic's own bar for showing an average at all.
  const { data: settings } = useQuery({
    queryKey: ["feedback-settings", "recommendation"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("feedback_settings").select("recommend_min_responses,recommend_min_rating").limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // Skin figures for exactly these patients. One request, not one per patient:
  // the list is already bounded by the service's own patient count.
  const { data: progress = [] } = useQuery({
    queryKey: ["service-recommendation-progress", serviceId, patientIds.length],
    enabled: patientIds.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("skin_progress")
        .select("patient_id,improvement,comparable,area_key,matched_area")
        .in("patient_id", patientIds.slice(0, 500));
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: testimonialRows = [] } = useQuery({
    queryKey: ["service-testimonials", serviceId],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("patient_testimonials")
        .select("id,patient_id,service_id,statement,photo_url,video_url,is_published,sort_order,created_at")
        .eq("service_id", serviceId)
        .eq("is_published", true)
        .order("sort_order");
      if (error) throw error;

      // The names come separately rather than as an embed. patient_testimonials
      // reaches patients by one foreign key today, but it also reaches services,
      // and AGENTS.md is firm that an embed must name its relationship. Two
      // small queries need no relationship named at all, and this one runs once
      // per service rather than per row.
      const ids = [...new Set((data ?? []).map((t) => t.patient_id).filter((v): v is string => !!v))];
      const names = new Map<string, string>();
      if (ids.length) {
        const { data: people, error: peopleError } = await supabase
          .from("patients").select("id,first_name,last_name").in("id", ids);
        if (peopleError) throw peopleError;
        for (const person of people ?? []) {
          if (person.id) names.set(person.id, `${person.first_name ?? ""} ${person.last_name ?? ""}`.trim());
        }
      }

      return (data ?? []).map((t) => ({
        ...t, patient_name: t.patient_id ? names.get(t.patient_id) ?? null : null,
      }));
    },
  });

  const summary = useMemo(
    () => summariseRecommendation(rows, progress, {
      minResponses: settings?.recommend_min_responses ?? 5,
      minRating: Number(settings?.recommend_min_rating ?? 0),
    }),
    [rows, progress, settings]);

  const topIds = summary.topPatients.map((p) => p.patientId);

  // One recent photograph each, for the five on screen only.
  const { data: photos = [] } = useQuery({
    queryKey: ["service-recommendation-photos", serviceId, topIds.join(",")],
    enabled: topIds.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("patient_photos").select("patient_id,photo_url,taken_at")
        .in("patient_id", topIds).order("taken_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const photoFor = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of photos) {
      if (p.patient_id && p.photo_url && !map.has(p.patient_id)) map.set(p.patient_id, p.photo_url);
    }
    return map;
  }, [photos]);

  const testimonials = useMemo(() => publishedTestimonials(testimonialRows), [testimonialRows]);
  const shown = showAll ? testimonials : testimonials.slice(0, TESTIMONIAL_PREVIEW);

  if (isLoading) return <p className="py-6 text-sm text-muted-foreground">Looking up this service's patients…</p>;

  return (
    <div className="min-w-0 space-y-6 pt-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Figure icon={Users} label="Patients treated" value={summary.patients.toLocaleString("en-IN")} delay={0}
          caption={`across ${summary.visits.toLocaleString("en-IN")} visit${summary.visits === 1 ? "" : "s"}`} />
        <Figure icon={TrendingUp} tint="bg-success/10 text-success" label="Average improvement" delay={0.05}
          value={summary.avgImprovement === null ? "—" : `${Math.round(summary.avgImprovement)}%`}
          caption={summary.measuredPatients
            /* Who the figure covers, never what caused it. */
            ? `patients who have had this · measured for ${summary.measuredPatients} of ${summary.patients}`
            : "No patient of this service has a skin measurement yet"} />
        <RatingFigure summary={summary} delay={0.1} />
      </div>

      <Section title="Top patients" count={summary.topPatients.length}>
        {summary.topPatients.length === 0 ? (
          <p className="text-sm text-muted-foreground">No patient of this service can be identified yet.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {summary.topPatients.map((p, i) => (
                <PatientCard key={p.patientId} patient={p} photoUrl={photoFor.get(p.patientId) ?? null} rank={i} />
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Ranked by measured improvement, then their own rating. Photographs are blurred on this screen only.
            </p>
          </>
        )}
      </Section>

      <Section title="Patient testimonials" count={testimonials.length}>
        {testimonials.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None recorded for this service yet. Testimonials are added on a patient's own record, under Testimonials.
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((t, i) => (
                <TestimonialCard key={t.id} testimonial={t} rank={i} onOpen={() => setReading(t)} />
              ))}
            </div>
            {testimonials.length > TESTIMONIAL_PREVIEW && (
              <Button variant="outline" size="sm" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Show fewer" : `Read more (${testimonials.length - TESTIMONIAL_PREVIEW} more)`}
              </Button>
            )}
          </>
        )}
      </Section>

      <Dialog open={!!reading} onOpenChange={(next) => { if (!next) setReading(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden />
              {reading?.patientName}
            </DialogTitle>
          </DialogHeader>
          {reading && (
            <div className="space-y-4">
              {reading.videoEmbedUrl && (
                <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                  <iframe src={reading.videoEmbedUrl} title="Patient testimonial" className="h-full w-full"
                    allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen referrerPolicy="strict-origin-when-cross-origin" loading="lazy" />
                </div>
              )}
              {reading.photoUrl && (
                <img src={reading.photoUrl} alt="" className="max-h-72 w-full rounded-xl object-contain" />
              )}
              <blockquote className="text-sm leading-relaxed [overflow-wrap:anywhere]">{reading.statement}</blockquote>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
