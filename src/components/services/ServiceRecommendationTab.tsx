import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { format, parseISO } from "date-fns";
import { Eye, Presentation, Quote, Sparkles, Star, TrendingUp, Users, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useServiceUsage } from "@/hooks/useServiceUsage";
import {
  summariseRecommendation, visitSpan, type ServiceRecommendation, type TopPatient,
} from "@/lib/serviceRecommendation";
import {
  publishedTestimonials, statementPreview, TESTIMONIAL_PREVIEW, type Testimonial,
} from "@/lib/testimonials";
import { maskedName } from "@/lib/maskedName";
import {
  disclosedPair, disclosedPhotoUrl, pairBlocker, photoDisclosure, staffBlur,
  type DisclosedPair, type PhotoCandidate,
} from "@/lib/photoDisclosure";
import { frameStyle, type NormalisedBox } from "@/lib/faceMask";
import { CARD_PHOTO_BOX, MARK_PHOTO_BOX, resizedPhotoUrl } from "@/lib/storageImage";
import { usePhotoPreparation, type PhotoState, type PhotoToPrepare } from "@/hooks/usePhotoPreparation";
import { toast } from "sonner";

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
 * - Only a FACE is blurred on the staff panel, and only while it is neither
 *   masked nor confirmed. A palm, an arm or a scalp is shown as it is: the
 *   clinic's rule is "mask eyes and lips if a face is involved, other body
 *   parts are fine as they are", and blurring a hand told a clinician nothing
 *   while making the screen look broken. Be clear what the blur is worth
 *   either way: a CSS filter over an image in a PUBLIC storage bucket, so the
 *   original is reachable by anyone holding the URL. A courtesy on a
 *   staff-only screen, not anonymisation.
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

/**
 * One photograph, cropped to the treated area.
 *
 * The crop is CSS, not a second file: the masked copy has the same dimensions
 * as the original, so one box serves both and nothing has to be re-encoded to
 * change a frame later.
 *
 * The wrapper has to take the crop's own shape or the picture is stretched,
 * and that shape depends on the image's real pixel size - which is only known
 * once it has loaded. So it starts square and takes its true shape on load.
 * The alternative, measuring first and rendering after, leaves a hole in the
 * card for a whole round trip.
 */
/** What a staff card says while a comparison is not ready. */
const WAITING_FOR: Record<string, string> = {
  preparing: "Still being prepared \u2014 covered where there is a face, then framed on the treated area. This happens by itself while this panel is open.",
  cover: "No face was found in these, so no cover could be drawn. Check them and they can be shown.",
  unframeable: "The treated area could not be found in these photographs, so there is nothing to crop to.",
  area: "This body area is never shown to another patient.",
  photo: "No before-and-after pair was recorded for this patient.",
};

function CroppedImage({ src, frame, blur, className }: {
  src: string; frame: NormalisedBox | null; blur: boolean; className?: string;
}) {
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const style = natural ? frameStyle(frame, natural.w, natural.h) : null;
  const dim = blur ? "scale-110 blur-[6px]" : "";
  // The small copy, which keeps the photograph's shape - so the proportions
  // measured from it place the crop exactly where the original would. If
  // storage ever refuses to make one, the original is still a photograph.
  const [original, setOriginal] = useState(false);
  const shown = original ? src : resizedPhotoUrl(src, CARD_PHOTO_BOX);
  const fallBack = () => { if (!original && shown !== src) { setNatural(null); setOriginal(true); } };

  if (!style) {
    return (
      <span className={`relative block aspect-square overflow-hidden ${className ?? ""}`}>
        <img
          src={shown} alt="" aria-hidden loading="lazy" onError={fallBack}
          onLoad={(e) => setNatural({
            w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight,
          })}
          className={`h-full w-full object-cover ${dim}`}
        />
      </span>
    );
  }
  return (
    <span className={`relative block overflow-hidden ${className ?? ""}`}
      style={{ aspectRatio: String(style.aspectRatio) }}>
      <img
        src={shown} alt="" aria-hidden loading="lazy" onError={fallBack}
        className={`absolute max-w-none object-cover ${dim}`}
        style={{ width: style.width, height: style.height, left: style.left, top: style.top }}
      />
    </span>
  );
}

/** The photograph, blurred only if it is an unresolved face, or initials. */
function PatientMark({ patient, photoUrl, tint, blur, label }: {
  patient: TopPatient; photoUrl: string | null; tint: string; blur: boolean; label: string;
}) {
  const [failed, setFailed] = useState(false);
  const [original, setOriginal] = useState(false);
  const small = photoUrl && !original ? resizedPhotoUrl(photoUrl, MARK_PHOTO_BOX) : photoUrl;
  if (photoUrl && !failed) {
    return (
      <span className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-xl ring-1 ring-border">
        {/* `blur` now means one specific thing: a staff screen showing a
            face-area original that has neither had bars burned into it nor
            been confirmed by a clinician. A burned mask needs no blur, a
            confirmed photograph has already been looked at, and a hand was
            never the clinic's concern. See staffBlur in photoDisclosure.ts. */}
        <img
          src={small ?? photoUrl} alt="" aria-hidden
          onError={() => (!original && small !== photoUrl ? setOriginal(true) : setFailed(true))}
          className={`h-full w-full object-cover ${blur ? "scale-110 blur-[6px]" : ""}`}
        />
        {blur && <span className="absolute inset-0 bg-foreground/5" />}
      </span>
    );
  }
  return (
    <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl font-display text-lg font-semibold ring-1 ring-border ${tint}`}>
      {initials(label || patient.patientName)}
    </span>
  );
}

/**
 * The change itself: what the area looked like before, and after.
 *
 * Shown only when both halves are disclosable - see disclosedPair. Blurred
 * only where staffBlur says so: an unresolved face on the staff panel. On the
 * patient-facing view nothing arrives here that was not cleared, masked or
 * confirmed, so there is never anything to blur.
 */
function BeforeAfter({ pair, blur }: { pair: DisclosedPair; blur: boolean }) {
  const shots = [
    ["Before", pair.before, pair.beforeFrame],
    ["After", pair.after, pair.afterFrame],
  ] as const;
  return (
    <div className="mt-3 grid grid-cols-2 gap-2" data-testid="before-after">
      {shots.map(([label, src, frame]) => (
        <figure key={label} className="min-w-0">
          <CroppedImage src={src} frame={frame} blur={blur}
            className="rounded-lg ring-1 ring-border" />
          <figcaption className="mt-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

function CheckPhotographsDialog({ open, onOpenChange, patient, before, after, onConfirm }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  patient: TopPatient; before: string | null; after: string | null;
  onConfirm: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const shots: Array<[string, string]> = [];
  if (before) shots.push(["Before", before]);
  if (after) shots.push(["After", after]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Can anyone be identified in these?</DialogTitle>
          <DialogDescription>
            {patient.patientName} &middot; {patient.area ?? "measured area"}. The detector found no
            eyes or mouth, so no mask could be drawn and these stay hidden from patients until
            somebody says they are safe to show. Shown here full size and unblurred.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {shots.map(([label, src]) => (
            <figure key={label} className="min-w-0">
              <span className="block overflow-hidden rounded-lg ring-1 ring-border">
                <img src={src} alt="" aria-hidden className="aspect-square w-full object-cover" />
              </span>
              <figcaption className="mt-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {label}
              </figcaption>
            </figure>
          ))}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Keep hidden
          </Button>
          <Button type="button" disabled={saving} onClick={async () => {
            setSaving(true);
            try {
              await onConfirm();
              toast.success("These photographs can now be shown to patients");
              onOpenChange(false);
            } catch (e) {
              // Until the migration that adds the confirmation columns has
              // been applied, this is the error a clinician would otherwise
              // see raw. Say what it means.
              toast.error("Could not record that", {
                description: e instanceof Error ? e.message : "Please try again",
              });
            } finally {
              setSaving(false);
            }
          }}>
            {saving ? "Saving\u2026" : "No face \u2014 show to patients"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PatientCard({
  patient, photo, beforePhoto, rank, patientFacing, onCheck,
}: {
  patient: TopPatient;
  photo: PhotoCandidate; beforePhoto: PhotoCandidate;
  rank: number; patientFacing: boolean;
  /** Offered only on the staff panel, and only when a clinician can unblock the pair. */
  onCheck?: (() => void) | undefined;
}) {
  const reduced = useReducedMotion();
  const rise = reduced ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };
  const span = visitSpan(patient.firstVisit, patient.lastVisit);
  const tint = AVATAR_TINTS[rank % AVATAR_TINTS.length];

  // On the patient-facing view the photograph is gated by the area the figure
  // was measured on: a face appears as a burned mask, or as itself only once a
  // clinician has confirmed nobody is in it. Short of that this resolves to
  // null and the card shows initials - it fails closed rather than falling
  // back to the original.
  const shown = patientFacing
    ? disclosedPhotoUrl(patient.areaKey, photo.url, photo.maskedUrl, photo.confirmedNoFace)
    : photo.url ?? null;
  // The staff panel shows the same comparison the patient will be shown, so a
  // clinician can see what is about to go on screen. It asks disclosedPair
  // either way rather than taking the originals, so staff never see a pair the
  // patient view would refuse.
  const pair = disclosedPair(patient.areaKey, beforePhoto, photo);
  // What a staff card says instead of a comparison, so an empty card is never
  // a mystery. Not shown to patients, who are told nothing about machinery.
  const waiting = patientFacing ? null : pairBlocker(patient.areaKey, beforePhoto, photo);
  const name = patientFacing ? maskedName(patient.patientName) : patient.patientName;
  // Settled = there is nothing left to hide in THIS photograph: the bars are
  // burned in, or a clinician has looked and said there is no face. Asked of
  // each half separately, because a pair can legitimately be one of each -
  // the model masked one and found no face in the other - and asking it of
  // the pair as a whole left that case blurred for no reason.
  const settled = (c: PhotoCandidate) => !!c.maskedUrl || c.confirmedNoFace === true;
  const resolved = settled(photo) && settled(beforePhoto);
  const blur = staffBlur(patient.areaKey, patientFacing, resolved);

  return (
    <motion.div {...rise} transition={{ duration: 0.3, ease: "easeOut", delay: reduced ? 0 : rank * 0.05 }}
      className="stat-card min-w-0 p-4">
      <div className="flex min-w-0 items-start gap-3">
        {/* Initials once the comparison is below, because the mark WAS the
            after photograph and showing it twice in one card reads as a
            mistake. The avatar says who; the pair says what changed. */}
        <PatientMark patient={patient} photoUrl={pair ? null : shown} tint={tint}
          blur={blur} label={name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{name}</p>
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

      {pair && <BeforeAfter pair={pair} blur={blur} />}
      {!pair && !patientFacing && waiting && (
        <p className="mt-3 text-[11px] text-muted-foreground">{WAITING_FOR[waiting]}</p>
      )}
      {!pair && onCheck && (
        <Button type="button" variant="outline" size="sm" className="mt-2 w-full"
          onClick={onCheck}>
          <Eye className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Check these photographs
        </Button>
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
  const [showcaseOpen, setShowcaseOpen] = useState(false);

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
        // before_photo_id and after_photo_id are load-bearing: bestAreaByPatient
        // reads them, and without them every card resolves to no photograph at
        // all. Asserted in serviceRecommendation.test.ts against this file,
        // because unit tests hand the mapping these fields directly and a
        // stubbed query supplies them too - so nothing else notices the select.
        .select("patient_id,improvement,comparable,area_key,matched_area,before_photo_id,after_photo_id")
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

  const thresholds = useMemo(() => ({
    minResponses: settings?.recommend_min_responses ?? 5,
    minRating: Number(settings?.recommend_min_rating ?? 0),
  }), [settings]);

  const summary = useMemo(
    () => summariseRecommendation(rows, progress, thresholds),
    [rows, progress, thresholds]);

  const testimonials = useMemo(() => publishedTestimonials(testimonialRows), [testimonialRows]);
  const shown = showAll ? testimonials : testimonials.slice(0, TESTIMONIAL_PREVIEW);

  /**
   * The patient-facing list, which leaves out anyone whose testimonial is on
   * the same screen. Their full name sits beside their own words - the one
   * thing they agreed to - and a masked card for the same person above it
   * hands the reader the key: "Ha****, left cheek, 92%" over "Harshitha
   * Shetty" is not anonymised at all.
   */
  const patientSummary = useMemo(
    () => summariseRecommendation(rows, progress, {
      ...thresholds,
      excludePatientIds: testimonials.map((t) => t.patientId).filter((id): id is string => !!id),
    }),
    [rows, progress, thresholds, testimonials]);

  /**
   * The photographs the figures were actually measured FROM.
   *
   * This used to fetch each patient's most recent photo of anything, which is
   * how a card showing 85% for "palmar right hand" ended up beside a
   * photograph of a face. Every comparable figure carries its own
   * after_photo_id - all 5,905 of them - so the right picture is simply a
   * lookup, and it is also the one the percentage is about.
   */
  const cardPhotoIds = useMemo(
    () => [...new Set(
      [...summary.topPatients, ...patientSummary.topPatients]
        // Both halves. The before was carried through every layer and dropped
        // here, so the card could only ever show what somebody looked like
        // afterwards - which says a treatment happened, not what it did.
        .flatMap((p) => [p.beforePhotoId, p.afterPhotoId])
        .filter((id): id is string => !!id),
    )],
    [summary.topPatients, patientSummary.topPatients]);

  const { data: photos = [] } = useQuery({
    queryKey: ["service-recommendation-photos", cardPhotoIds.join(",")],
    enabled: cardPhotoIds.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("patient_photos").select("id,photo_url").in("id", cardPhotoIds);
      if (error) throw error;
      return data ?? [];
    },
  });

  /**
   * Every photograph in a top-patient pair, with what it needs doing to it.
   *
   * All of them, not just the faces: a face needs its eyes and mouth covered,
   * and EVERY photograph needs framing on the area that was treated, because
   * a prospective patient looking at a whole head cannot see what changed on
   * one cheek. Both come back from one model call per photograph.
   *
   * Prepared here, in the staff panel, because that is where a clinician
   * looks before turning the screen round - and because it means the work
   * happens by itself rather than waiting for somebody to go and do it.
   */
  const toPrepare = useMemo<PhotoToPrepare[]>(() => {
    const byId = new Map<string, PhotoToPrepare>();
    for (const p of patientSummary.topPatients) {
      const needsMask = photoDisclosure(p.areaKey) === "mask";
      // Both halves, because a pair is all-or-nothing: preparing only the
      // after would leave every comparison permanently half-ready.
      for (const id of [p.beforePhotoId, p.afterPhotoId]) {
        if (id) byId.set(id, { id, area: p.area ?? null, needsMask });
      }
    }
    return [...byId.values()];
  }, [patientSummary.topPatients]);

  const { byPhoto: preparedFor, confirmNoFace } = usePhotoPreparation(toPrepare);
  /** The patient whose photographs a clinician is being asked to judge. */
  const [checking, setChecking] = useState<TopPatient | null>(null);

  const photoFor = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of photos) if (p.id && p.photo_url) map.set(p.id, p.photo_url);
    return map;
  }, [photos]);

  /** One half of a comparison, gathered from the places it lives. */
  const candidate = (photoId: string | null | undefined): PhotoCandidate => {
    const state: PhotoState | undefined = photoId ? preparedFor.get(photoId) : undefined;
    return {
      url: (photoId ? photoFor.get(photoId) : undefined) ?? null,
      maskedUrl: state?.maskedUrl ?? null,
      confirmedNoFace: state?.confirmedNoFace === true,
      frame: state?.frame ?? null,
      coverOutcome: state?.maskOutcome ?? null,
      frameOutcome: state?.frameOutcome ?? null,
    };
  };

  /**
   * Whether a clinician could unblock this patient's pair by looking at it.
   *
   * Asked of pairBlocker rather than worked out again here, so the button and
   * the sentence beside it can never disagree about what is wrong.
   */
  const awaitingCheck = (p: TopPatient): boolean =>
    pairBlocker(p.areaKey, candidate(p.beforePhotoId), candidate(p.afterPhotoId)) === "cover";

  if (isLoading) return <p className="py-6 text-sm text-muted-foreground">Looking up this service's patients…</p>;

  const content = (patientFacing: boolean) => {
    const view = patientFacing ? patientSummary : summary;
    return (
    <div className="min-w-0 space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Figure icon={Users} label="Patients treated" value={view.patients.toLocaleString("en-IN")} delay={0}
          caption={`across ${view.visits.toLocaleString("en-IN")} visit${view.visits === 1 ? "" : "s"}`} />
        <Figure icon={TrendingUp} tint="bg-success/10 text-success" label="Average improvement" delay={0.05}
          value={view.avgImprovement === null ? "—" : `${Math.round(view.avgImprovement)}%`}
          caption={view.measuredPatients
            /* Who the figure covers, never what caused it. */
            ? `patients who have had this · measured for ${view.measuredPatients} of ${view.patients}`
            : "No patient of this service has a skin measurement yet"} />
        <RatingFigure summary={view} delay={0.1} />
      </div>

      <Section title="Top patients" count={view.topPatients.length}>
        {view.topPatients.length === 0 ? (
          <p className="text-sm text-muted-foreground">No patient of this service can be identified yet.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {view.topPatients.map((p, i) => (
                <PatientCard key={p.patientId} patient={p} rank={i} patientFacing={patientFacing}
                  photo={candidate(p.afterPhotoId)} beforePhoto={candidate(p.beforePhotoId)}
                  onCheck={!patientFacing && awaitingCheck(p) ? () => setChecking(p) : undefined} />
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {patientFacing
                ? "Real results from this clinic. Names are shortened and a face is never shown unmasked."
                : "Ranked by measured improvement, then their own rating. Only an unresolved face is blurred here; the patient view applies its own rules."}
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

    </div>
    );
  };

  return (
    <div className="min-w-0 space-y-4 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          What this service can show a patient who is deciding.
        </p>
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setShowcaseOpen(true)}>
          <Presentation className="h-4 w-4" aria-hidden /> Show to patient
        </Button>
      </div>

      {content(false)}

      {/* Same reason as the dialog below: mounted once, outside content(). */}
      {checking && (
        <CheckPhotographsDialog
          open={!!checking} onOpenChange={(next) => { if (!next) setChecking(null); }}
          patient={checking}
          before={checking.beforePhotoId ? photoFor.get(checking.beforePhotoId) ?? null : null}
          after={checking.afterPhotoId ? photoFor.get(checking.afterPhotoId) ?? null : null}
          onConfirm={() => confirmNoFace(
            [checking.beforePhotoId, checking.afterPhotoId].filter((id): id is string => !!id))}
        />
      )}

      {/* Rendered ONCE, outside content(), because content() is called twice -
          for the panel and again inside the showcase. Two DialogContents bound
          to the same state both mount and overlap. */}
      <Dialog open={!!reading} onOpenChange={(next) => { if (!next) setReading(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden />
              {/* A testimonial is the one thing a patient agreed to put their
                  name to, so it keeps it even here. */}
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

      {/* Full screen, no edit chrome, nothing clinical-internal: the screen is
          turned round and a patient looks at it. Shaped after the knowledge
          article's patient view, which the clinic already uses this way. */}
      <Dialog open={showcaseOpen} onOpenChange={setShowcaseOpen}>
        <DialogContent
          className="grid h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none border-0 p-0 left-0 top-0 [&>button]:hidden"
          data-testid="service-patient-showcase"
        >
          <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <DialogTitle className="truncate font-display text-base font-semibold sm:text-lg">
                {serviceName}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Results from patients of this clinic
              </DialogDescription>
            </div>
            <Button variant="ghost" size="sm" className="shrink-0 gap-1.5" onClick={() => setShowcaseOpen(false)}>
              <X className="h-4 w-4" aria-hidden /> Close
            </Button>
          </header>
          <div className="overflow-y-auto px-4 py-6 sm:px-8">
            <div className="mx-auto w-full max-w-5xl">{content(true)}</div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
