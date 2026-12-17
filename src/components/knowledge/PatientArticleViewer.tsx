import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft, CalendarDays, Check, Clock, ExternalLink, Hourglass, Languages,
  Library, PlayCircle, Printer, Search, Smile, Sparkles, X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  articleResources, KNOWLEDGE_BUCKET, matchesDemographics,
  type KnowledgeArticle, type KnowledgeResource,
} from "@/lib/knowledge";
import { bannerTint, coverPath } from "@/lib/knowledgeBrowse";
import {
  factCards, patientFacts, patientSummaryIsPublic, PATIENT_SUMMARY_DISCLAIMER,
  type FactCardKey,
} from "@/lib/patientSummary";
import { embeddableVideo, VIDEO_PROVIDER_LABEL } from "@/lib/videoEmbed";
import { splitPatientMedia } from "@/lib/patientMedia";
import { serviceVideoResources, FOUND_VIDEO_HEADING } from "@/lib/serviceVideos";
import {
  articleInLanguage, ensureLanguageFont, handoutLabels, englishDisclaimer, isArticleLanguage,
  LANGUAGE_FONT_STACK, LANGUAGE_LABELS, offeredLanguages,
  type ArticleLanguage, type ArticleTranslation,
} from "@/lib/articleLanguage";
import bundledLogo from "@/assets/skin-clinic-logo.png";
import { handoutHeading, printPatientHandout } from "@/lib/patientHandout";
import { reserveTab } from "@/lib/newTab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";

/**
 * The article, full screen, for the patient to read.
 *
 * The clinic's goal for knowledge articles is a doctor turning the monitor
 * round and explaining a treatment. Until now that meant the patient summary
 * rendered inside the prescription dialog - a panel a few hundred pixels tall,
 * under the doctor's half-typed notes, with the article's internal
 * like/dislike counts and the doctors' own comments about it directly
 * underneath. This is the same content with the room in mind.
 *
 * ── What it deliberately does not contain ──
 *
 * No clinical protocol, no contraindications, no doctor feedback, no open
 * counts. Not hidden with CSS - simply never rendered, so there is nothing to
 * scroll down to and find. That is the one property worth a test of its own.
 *
 * Everything shown is the clinician-approved patient version: the same fields
 * the printed handout uses, so what a patient is shown and what they take home
 * cannot drift apart.
 */

const CARD_ICONS: Record<FactCardKey, typeof Clock> = {
  sessions: CalendarDays,
  each_visit: Clock,
  downtime: Hourglass,
  comfort: Smile,
  results_when: Sparkles,
};

/**
 * The clinic's own mark, on the screen a patient is shown.
 *
 * Same precedence the PDFs use (src/lib/reportPdf.ts): the logo uploaded in
 * Settings first, so one upload reaches every surface, and the bundled mark
 * as the fallback - it is always there, and this screen must never render a
 * broken image at a patient.
 *
 * Shares react-query's ["clinic-settings"] key with the Settings page rather
 * than opening a second query for the same row.
 */
export function ClinicMark() {
  const { data } = useQuery({
    queryKey: ["clinic-settings"],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clinic_settings").select("name,logo_url").limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const name = data?.name?.trim() || "The Skin Clinic";
  return (
    <span className="flex min-w-0 items-center gap-3">
      {/* Big enough to read. The clinic's mark is a wordmark - the name is
          written inside the circle - so a 28px tile rendered it as a grey
          smudge. The white tile stays, with almost no padding: a logo saved
          with a transparent background would otherwise disappear against a
          dark header, and every pixel inside it belongs to the logo. */}
      <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-0.5 shadow-xs ring-1 ring-black/5 sm:h-14 sm:w-14">
        <img
          src={data?.logo_url || bundledLogo}
          alt=""
          aria-hidden
          className="h-full w-full object-contain"
          onError={(e) => { (e.currentTarget as HTMLImageElement).src = bundledLogo; }}
        />
      </span>
      <span className="truncate font-display text-base font-semibold sm:text-lg">{name}</span>
    </span>
  );
}

/**
 * The videos a search found for this article's service.
 *
 * These are not the article's resources and deliberately do not go through
 * them: an article's resources are doctor-reviewed content, snapshotted
 * immutably on every write, and a scheduled refresh writing there would fill
 * the review history with edits no doctor made. They live in service_videos
 * and arrive here instead, mapped into the same shape the player already
 * takes so embeddableVideo stays the only thing deciding what may be framed.
 *
 * Staff-only at the database. A failure is silent on purpose - a patient is
 * sitting in front of this screen, and a red box where the videos should be
 * tells them nothing they can use.
 */
function useServiceVideos(serviceId: string | null | undefined) {
  const { data } = useQuery({
    queryKey: ["service-videos", serviceId],
    enabled: !!serviceId,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("service_videos")
        .select("id,video_id,title,channel,rank,hidden_at")
        .eq("service_id", serviceId as string)
        .is("hidden_at", null)
        .order("rank");
      if (error) throw error;
      return data ?? [];
    },
  });
  return useMemo(() => serviceVideoResources(data), [data]);
}

/** Which slice of the article the doctor is showing. */
type PatientTab = "all" | "overview" | "photos" | "videos";

type ViewerArticle = Pick<
  KnowledgeArticle,
  "id" | "title" | "summary" | "status" | "is_active" | "patient_summary" | "patient_facts" | "resources"
> & Partial<Pick<KnowledgeArticle, "cover_image_path" | "service_id">>;

/**
 * A section that arrives as you reach it.
 *
 * Opacity and a small translate only, and nothing at all when the reader has
 * asked for reduced motion - the page then simply renders, which is the
 * fallback the project's visual rules require. `once` so that scrolling back
 * up does not replay anything while somebody is reading.
 */
function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const reduced = useReducedMotion();
  // The class has to land on the element either way: it carries the grid
  // placement, so dropping it on the reduced-motion path would move the
  // section into the wrong column for exactly the readers who cannot see it
  // happen.
  if (reduced) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.4, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

/** A signed URL for a picture in the private bucket. Shares react-query's
 *  cache with ArticleResources, which asks under the same key. */
function useSignedUrl(path: string | undefined) {
  return useQuery({
    queryKey: ["knowledge-resource-url", path],
    enabled: !!path,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      if (!path) return null;
      const { data, error } = await supabase.storage.from(KNOWLEDGE_BUCKET).createSignedUrl(path, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

/**
 * The cover, across the top.
 *
 * Every article in the clinic already has one and nothing was showing it, so
 * the patient view opened on a wall of grey text. A brochure leads with a
 * picture; this is that picture, with the title over it. Where an article has
 * no cover the same band is drawn as a tint derived from the article's id, so
 * the layout never collapses to text alone.
 */
function Hero({ article, headingLevel = 1, language = "en" }: { article: ViewerArticle; headingLevel?: 1 | 2; language?: ArticleLanguage }) {
  const path = coverPath(article as Pick<KnowledgeArticle, "cover_image_path">);
  const { data: cover } = useSignedUrl(path ?? undefined);
  // Embedded in the article page, the page's own <h1> already names the
  // article; a second one would leave the page with two level-1 headings
  // and a screen reader with no idea which one is the page.
  const Title = headingLevel === 1 ? "h1" : "h2";
  return (
    <div className="relative isolate h-44 w-full overflow-hidden sm:h-64 lg:h-80">
      {cover ? (
        <img src={cover} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className={`absolute inset-0 bg-gradient-to-br ${bannerTint(article.id)}`} aria-hidden />
      )}
      {/* Dark enough under the words to clear the contrast bar whatever the
          picture is, and nothing but a gradient above it. */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/45 to-black/10" aria-hidden />
      <div className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-[1500px] px-4 pb-5 sm:px-8 sm:pb-7 xl:px-12">
        {/* handoutLabels, not the English string this used to be: the kicker
            sits directly above a translated title, and its translation was
            already written - it simply was not being asked for. */}
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-white/80">
          {handoutLabels(language).kicker}
        </p>
        <Title className="mt-1 text-pretty text-2xl font-semibold leading-tight text-white sm:text-[2rem]">
          {article.title}
        </Title>
      </div>
    </div>
  );
}

function Picture({ resource }: { resource: KnowledgeResource }) {
  // Two ways a picture reaches an article: uploaded to the private bucket
  // (a path, which has to be signed) or pasted as a "Picture link" (a plain
  // url). Both are offered in the editor, so both are shown here.
  const { data: signed, error } = useSignedUrl(resource.path);
  const url = resource.path ? signed : resource.url;
  if (error) return null;
  return (
    <figure className="overflow-hidden rounded-xl border bg-muted/30">
      {url ? (
        <img
          src={url}
          alt={resource.note || resource.title}
          loading="lazy"
          className="max-h-[60vh] w-full bg-background object-contain"
        />
      ) : (
        <div className="flex h-56 items-center justify-center text-sm text-muted-foreground">Loading picture…</div>
      )}
      {resource.note && (
        <figcaption className="border-t px-4 py-2.5 text-sm text-muted-foreground">{resource.note}</figcaption>
      )}
    </figure>
  );
}

function UploadedVideo({ resource }: { resource: KnowledgeResource }) {
  const { data: url } = useSignedUrl(resource.path);
  if (!url) return null;
  return (
    <figure className="overflow-hidden rounded-xl border bg-black">
      <video controls preload="metadata" src={url} className="max-h-[60vh] w-full" />
      {resource.note && (
        <figcaption className="border-t bg-background px-4 py-2.5 text-sm text-muted-foreground">{resource.note}</figcaption>
      )}
    </figure>
  );
}

function EmbeddedVideo({ resource }: { resource: KnowledgeResource }) {
  const video = embeddableVideo(resource.url);
  if (!video) return null;
  return (
    <figure className="overflow-hidden rounded-xl border">
      <div className="aspect-video w-full bg-black">
        <iframe
          src={video.embedUrl}
          title={resource.title || VIDEO_PROVIDER_LABEL[video.provider]}
          className="h-full w-full"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
        />
      </div>
      <figcaption className="border-t px-4 py-2.5 text-sm text-muted-foreground">
        {resource.note || resource.title}
      </figcaption>
    </figure>
  );
}

/** Pictures and video, in the order the clinician attached them. */
function Player({ resource }: { resource: KnowledgeResource }) {
  return resource.path ? <UploadedVideo resource={resource} /> : <EmbeddedVideo resource={resource} />;
}

/**
 * The playable videos, headed so a patient knows to look up.
 *
 * The clinic's own videos come first and unlabelled, because a doctor put
 * them there on purpose. The found ones follow under their own heading: a
 * patient should be able to see which videos the clinic chose and which came
 * off YouTube by itself, and a doctor should be able to tell at a glance
 * which of the two they are about to play.
 */
function Videos({ videos, found }: { videos: KnowledgeResource[]; found: KnowledgeResource[] }) {
  if (!videos.length && !found.length) return null;
  return (
    <div className="space-y-3">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <PlayCircle className="h-5 w-5 text-primary" aria-hidden /> Watch
      </h2>
      {videos.map((r) => <Player key={r.id} resource={r} />)}

      {found.length > 0 && (
        <div className="space-y-3 pt-1">
          {/* Only worth saying when the clinic also added its own; otherwise
              it labels the only thing on the page. */}
          {videos.length > 0 && (
            <h3 className="text-sm font-semibold text-muted-foreground">{FOUND_VIDEO_HEADING}</h3>
          )}
          {found.map((r) => <Player key={r.id} resource={r} />)}
        </div>
      )}
    </div>
  );
}

function Pictures({ pictures }: { pictures: KnowledgeResource[] }) {
  if (!pictures.length) return null;
  return <>{pictures.map((r) => <Picture key={r.id} resource={r} />)}</>;
}

/** Further reading - which is where the clinic's "video" web pages land. */
function ReadMore({ links, readMoreLabel }: { links: KnowledgeResource[]; readMoreLabel: string }) {
  if (!links.length) return null;
  return (
    <div className="rounded-xl border bg-muted/20 p-4">
      <h3 className="mb-2 text-sm font-semibold">{readMoreLabel}</h3>
      <ul className="space-y-1.5">
        {links.map((r) => (
          <li key={r.id}>
            <a
              href={r.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-start gap-2 text-sm text-primary underline underline-offset-4"
            >
              <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {r.title}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Media, centred and capped.
 *
 * Across the full 1500px a 16:9 player is taller than the screen it is on,
 * and the patient would see nothing else.
 */
function MediaBlock({ children }: { children: React.ReactNode }) {
  return <section className="mx-auto w-full max-w-4xl space-y-5">{children}</section>;
}

function PointList({ title, points, mark }: { title: string; points?: string[]; mark: "do" | "dont" }) {
  if (!points?.length) return null;
  const Icon = mark === "do" ? Check : X;
  return (
    <section className={`rounded-2xl border p-5 ${mark === "do" ? "border-success/25 bg-success/[0.06]" : "border-destructive/25 bg-destructive/[0.05]"}`}>
      <h3 className="mb-3 flex items-center gap-2 text-base font-semibold">
        <span className={`grid h-6 w-6 place-items-center rounded-full ${mark === "do" ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
        {title}
      </h3>
      <ul className="space-y-2.5">
        {points.map((p, i) => (
          <li key={i} className="flex gap-2.5 text-[15px] leading-relaxed">
            {/* Colour never carries the meaning on its own - the tick, the
                cross and the heading all say it too, which is also what makes
                the monochrome printed handout readable. */}
            <Icon
              className={`mt-1 h-4 w-4 shrink-0 ${mark === "do" ? "text-success" : "text-destructive"}`}
              aria-hidden
            />
            <span>{p}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The body of one article, as a patient reads it. */
/**
 * The patient version itself, without the dialog around it.
 *
 * Exported because the article page's "For the patient" tab has to show the
 * same thing. That tab used to render a separate, older component, so a
 * clinician checking their own wording saw a layout no patient would ever be
 * shown - the one way the preview and the real thing were free to drift. One
 * component now, so they cannot.
 */
export function PatientArticleBody({
  article, headingLevel = 1, language = "en",
}: { article: ViewerArticle; headingLevel?: 1 | 2; language?: ArticleLanguage }) {
  // The headings and card labels in the same language as the words under
  // them. The sheet does this too, from the same table, so screen and paper
  // cannot end up half-translated in different halves.
  const t = handoutLabels(language);
  const facts = patientFacts(article.patient_facts);
  const cards = factCards(facts).map((c) => ({ ...c, label: t.facts[c.key] ?? c.label }));
  const text = String(article.patient_summary ?? "").trim();
  const [lead, ...rest] = text ? text.split(/\n{2,}/).map((p) => p.trim()) : [];

  // One decision about what the resources are, shared with the tab bar, so a
  // Videos tab can never open on nothing.
  const { pictures, videos, links } = splitPatientMedia(article.resources);
  // Found for this service by the scheduled search, and counted towards the
  // Videos tab exactly as the clinic's own are: to a patient being shown one,
  // where it came from changes nothing about whether the tab should exist.
  const found = useServiceVideos(article.service_id);
  const [tab, setTab] = useState<PatientTab>("all");

  const anyVideo = videos.length > 0 || found.length > 0;

  // A tab is offered only when it has something in it. With neither pictures
  // nor videos there is nothing to filter and the bar does not appear at
  // all, which leaves an article without media exactly as it was.
  const hasMedia = pictures.length > 0 || anyVideo;
  const showTabs = hasMedia;
  const active: PatientTab = showTabs ? tab : "all";

  const showWords = active === "all" || active === "overview";
  const showPictures = (active === "all" || active === "photos") && pictures.length > 0;
  const showVideos = (active === "all" || active === "videos") && anyVideo;
  // Further reading is neither a photo nor a video, so it belongs with the
  // words - and that is where the clinic's AAD pages end up.
  const showLinks = showWords && links.length > 0;

  return (
    /* Edge to edge, and on a wide screen a spread rather than one column.
       A single column across 1800px would give lines nobody can read back
       to; a magazine answers this the same way - the words keep a sane
       measure and the pictures and figures take the other column. Below lg
       everything falls back into one column in this same DOM order, so a
       phone is unchanged. */
    <article className="w-full bg-background">
      <Hero article={article} headingLevel={headingLevel} language={language} />

      {showTabs && (
        /* Inside the scroll container, so on a phone it scrolls away rather
           than eating height for the whole article. */
        <div className="mx-auto w-full max-w-[1500px] px-4 pt-5 sm:px-8 xl:px-12">
          <Tabs value={active} onValueChange={(v) => setTab(v as PatientTab)}>
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              {pictures.length > 0 && <TabsTrigger value="photos">Photos</TabsTrigger>}
              {anyVideo && <TabsTrigger value="videos">Videos</TabsTrigger>}
            </TabsList>
          </Tabs>
        </div>
      )}

      <div className="mx-auto grid w-full max-w-[1500px] grid-cols-1 gap-x-10 gap-y-10 px-4 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_340px] xl:gap-x-14 xl:px-12">
        {showWords && lead && (
          <section className="space-y-4 lg:col-start-1">
            {/* The first paragraph carries the weight: larger, darker, and
                marked with a rule, so somebody who reads one thing reads the
                right thing. The rest follows at body size. */}
            <p className="border-l-[3px] border-primary/60 pl-4 text-lg font-medium leading-[1.65] text-foreground sm:text-xl">
              {lead}
            </p>
            {rest.map((p, i) => (
              <p key={i} className="whitespace-pre-wrap text-[17px] leading-[1.75]">{p}</p>
            ))}
          </section>
        )}

        {showWords && cards.length > 0 && (
          <Reveal className="lg:col-start-2 lg:row-start-1">
            <section className="lg:sticky lg:top-6">
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{t.glance}</h2>
              {/* Five across the page on a narrow screen, a stacked rail
                  beside the text on a wide one. */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-1">
                {cards.map(({ key, label, value }, i) => {
                  const Icon = CARD_ICONS[key];
                  return (
                    <div
                      key={key}
                      className="rounded-2xl border bg-gradient-to-b from-primary/[0.07] to-transparent p-4"
                      style={{ transitionDelay: `${i * 40}ms` }}
                    >
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/10">
                        <Icon className="h-[18px] w-[18px] text-primary" aria-hidden />
                      </span>
                      <p className="mt-3 text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
                      <p className="text-[15px] font-semibold leading-snug">{value}</p>
                    </div>
                  );
                })}
              </div>
            </section>
          </Reveal>
        )}

        {(showVideos || showPictures || showLinks) && (
          <Reveal className="lg:col-span-2">
            <MediaBlock>
              {showVideos && <Videos videos={videos} found={found} />}
              {showPictures && <Pictures pictures={pictures} />}
              {showLinks && <ReadMore links={links} readMoreLabel={t.read_more} />}
            </MediaBlock>
          </Reveal>
        )}

        {showWords && (facts.dos?.length || facts.donts?.length) ? (
          <Reveal className="lg:col-span-2">
            <div className="grid gap-4 sm:grid-cols-2">
              <PointList title={t.please_do} points={facts.dos} mark="do" />
              <PointList title={t.please_dont} points={facts.donts} mark="dont" />
            </div>
          </Reveal>
        ) : null}

        {showWords && facts.timeline?.length ? (
          <Reveal className="lg:col-span-2">
            <section>
              <h2 className="mb-4 text-lg font-semibold">{t.timeline}</h2>
              {/* Numbered steps, side by side where there is room. A vertical
                  track down the left of a 1500px page is mostly empty paper;
                  the numbers are what make it read as a sequence either way. */}
              <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {facts.timeline.map((step, i) => (
                  <li key={i} className="rounded-2xl border bg-gradient-to-b from-primary/[0.06] to-transparent p-5">
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                      {i + 1}
                    </span>
                    <p className="mt-3 text-[15px] font-semibold leading-snug">{step.when}</p>
                    <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{step.what}</p>
                  </li>
                ))}
              </ol>
            </section>
          </Reveal>
        ) : null}

        <p className="rounded-xl bg-muted/60 px-4 py-3 text-xs italic text-muted-foreground lg:col-span-2">
          {t.disclaimer}
          {language !== "en" && <span className="mt-1 block opacity-80">{englishDisclaimer()}</span>}
        </p>
      </div>
    </article>
  );
}

/** Shown when the article has no patient version written yet - the common
 *  case, since only a couple of the clinic's articles have one. */
function NothingToShow({ onWrite }: { onWrite?: () => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-20 text-center">
      <Library className="h-10 w-10 text-muted-foreground/50" aria-hidden />
      <h2 className="text-lg font-semibold">No patient version yet</h2>
      <p className="text-sm text-muted-foreground">
        This article has clinical notes but nothing written for the patient. A doctor or admin can write
        one — there is an AI draft to start from, and it still needs approval before any patient sees it.
      </p>
      {onWrite && <Button className="mt-1" onClick={onWrite}>Write the patient version</Button>}
    </div>
  );
}

/**
 * One treatment in the rack.
 *
 * The same cover picture the article's own Hero leads with, and the title
 * over it in white - so the shelf reads like a row of printed brochures
 * rather than a list of links. The cover is the only picture allowed here:
 * `coverPath` deliberately does NOT fall back to the article's attachments,
 * because those are clinical figures (skin cross-sections, anatomical
 * drawings) and the clinic asked for them to stay out of card headers.
 *
 * Nothing else about the article is read. No status, no engagement count, no
 * demographic rule - see this file's header for why that is a property worth
 * stating rather than a thing that merely happens to be true today.
 */
function LibraryTile({
  article, showing, onPick,
}: { article: ViewerArticle; showing: boolean; onPick: () => void }) {
  // ViewerArticle makes cover_image_path optional, so it is normalised here
  // rather than cast - coverPath already treats "" as "no cover".
  const { data: cover } = useSignedUrl(
    coverPath({ cover_image_path: article.cover_image_path ?? "" }) ?? undefined,
  );

  return (
    <button
      type="button"
      onClick={onPick}
      disabled={showing}
      aria-current={showing ? "true" : undefined}
      className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-card text-left shadow-xs transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:translate-y-0 disabled:hover:shadow-xs motion-reduce:transform-none motion-reduce:transition-none"
    >
      {/* The cover keeps a picture's shape rather than a fixed height, so a
          wide tile gets a proportionally taller photograph instead of a
          letterbox slot - which is what made the shelf look thin. */}
      <span className="relative isolate block aspect-[16/10] w-full shrink-0 overflow-hidden">
        {cover ? (
          <img
            src={cover}
            alt=""
            aria-hidden
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04] motion-reduce:transform-none motion-reduce:transition-none"
          />
        ) : (
          <span className={`absolute inset-0 block bg-gradient-to-br ${bannerTint(article.id)}`} aria-hidden />
        )}
        {/* Dark enough under the words to carry any photograph, exactly as
            the article's own hero does. */}
        <span className="absolute inset-0 block bg-gradient-to-t from-black/80 via-black/40 to-black/5" aria-hidden />
        {showing && (
          <span className="absolute right-3 top-3 rounded-full bg-background/90 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-foreground shadow-xs">
            Showing now
          </span>
        )}
        {/* A sibling of the overlays, never inside one: a title under an
            aria-hidden layer leaves the tile with no accessible name while
            getByText carries on passing. */}
        <span className="absolute inset-x-0 bottom-0 block px-4 pb-3 text-pretty text-lg font-semibold leading-tight text-white">
          {article.title}
        </span>
      </span>
      {article.summary && (
        <span className="line-clamp-3 block flex-1 p-4 text-sm leading-relaxed text-muted-foreground">
          {article.summary}
        </span>
      )}
    </button>
  );
}

/** The grid itself, so the two groups cannot drift apart. */
const TILE_GRID = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3";

function TileGroup({
  heading, articles, currentId, onPick, from,
}: {
  heading?: string;
  articles: ViewerArticle[];
  currentId: string;
  onPick: (a: ViewerArticle) => void;
  /** Where this group starts in the overall order, so the stagger carries
   *  across the heading rather than restarting at the second section. */
  from: number;
}) {
  if (!articles.length) return null;
  return (
    <section className="space-y-3">
      {heading && (
        <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{heading}</h2>
      )}
      <ul className={TILE_GRID}>
        {articles.map((a, i) => (
          <li key={a.id} className="h-full">
            {/* Capped delay: a long shelf must not leave the last tile
                arriving seconds after the first. */}
            <Reveal delay={Math.min((from + i) * 0.05, 0.4)} className="h-full">
              <LibraryTile article={a} showing={a.id === currentId} onPick={() => onPick(a)} />
            </Reveal>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The library, for "what else could you show me".
 *
 * Exported because the patient page needs the same grid: it replaced this
 * dialog, and browsing is the one thing it lost in the move.
 */
export function OtherArticles({
  currentId, age, gender, onPick, onBack,
}: {
  currentId: string;
  age: number | null;
  gender: string | null | undefined;
  onPick: (article: ViewerArticle) => void;
  onBack: () => void;
}) {
  const [term, setTerm] = useState("");
  const { data: articles = [], isLoading } = useQuery({
    queryKey: ["knowledge", "patient-library"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("knowledge_articles")
        .select("id,title,summary,status,is_active,patient_summary,patient_facts,resources,cover_image_path,service_id,gender,age_rule,min_age,max_age")
        .is("deleted_at", null)
        .eq("status", "published")
        .eq("is_active", true)
        .order("title");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Only what a patient may be shown: published, active and actually written.
  const ready = articles.filter((a) => patientSummaryIsPublic(a));
  const needle = term.trim().toLowerCase();
  const shown = needle
    ? ready.filter((a) =>
        `${a.title} ${a.summary}`.toLowerCase().includes(needle))
    : ready;

  // Suitability groups the shelf instead of labelling each tile. The old
  // per-card caption could only say "Suited to this patient" or "Written for
  // other patients", and the patient is sitting in front of the monitor
  // reading it. A heading over a group says the same thing to the doctor
  // without putting a verdict on the patient's own tile.
  const suited = shown.filter((a) => matchesDemographics(a, age, gender));
  const others = shown.filter((a) => !matchesDemographics(a, age, gender));
  // Where no demographics are known - the article page passes none - every
  // article lands in one group, and a heading over the only section would be
  // noise. So the headings appear only when there is really a split.
  const split = suited.length > 0 && others.length > 0;

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6 px-4 py-6 sm:px-8 xl:px-12" data-testid="patient-library">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={onBack} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back
        </Button>
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search treatments…"
            className="pl-9"
            aria-label="Search treatments"
          />
        </div>
      </div>

      {isLoading ? (
        /* The grid keeps its shape while it loads, rather than jumping into
           place underneath somebody who has started reading. */
        <ul className={TILE_GRID} aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="overflow-hidden rounded-2xl border bg-card shadow-xs">
              <div className="h-40 w-full animate-pulse bg-muted sm:h-44" />
              <div className="space-y-2 p-4">
                <div className="h-3 w-full animate-pulse rounded bg-muted" />
                <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
              </div>
            </li>
          ))}
        </ul>
      ) : !shown.length ? (
        <div className="rounded-2xl border border-dashed px-6 py-16 text-center">
          <Library className="mx-auto h-9 w-9 text-muted-foreground/50" aria-hidden />
          <p className="mt-3 text-sm text-muted-foreground">
            {ready.length ? "Nothing matches that search." : "No treatments have a patient version yet."}
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          <TileGroup
            heading={split ? "Suited to this patient" : undefined}
            articles={suited} currentId={currentId} onPick={onPick} from={0}
          />
          <TileGroup
            heading={split ? "Other treatments" : undefined}
            articles={others} currentId={currentId} onPick={onPick} from={suited.length}
          />
        </div>
      )}
    </div>
  );
}

export function PatientArticleViewer({
  article, open, onOpenChange, serviceName, age = null, gender, onWritePatientVersion,
}: {
  article: ViewerArticle | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serviceName?: string;
  /** The patient in the room, so the library can say what suits them. */
  age?: number | null;
  gender?: string | null;
  onWritePatientVersion?: () => void;
}) {
  const [shown, setShown] = useState<ViewerArticle | null>(null);
  const [browsing, setBrowsing] = useState(false);

  // The article passed in wins until the doctor picks another from the
  // library; reopening on a different article resets the choice.
  const current = shown?.id && shown.id !== article?.id ? shown : article;
  const ready = useMemo(() => !!current && patientSummaryIsPublic(current), [current]);

  /**
   * The approved translations for whatever article is on screen.
   *
   * Keyed on the SHOWN article, not the prop: "See other articles" changes
   * which article this is, and translations do not follow it. Drafts never
   * arrive here - the table's SELECT policy hides them from everyone but the
   * doctors doing the reviewing.
   */
  const { data: translations = [] } = useQuery({
    queryKey: ["knowledge", "translations", current?.id],
    enabled: !!current?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("knowledge_article_translations")
        .select("id,language,title,patient_summary,patient_facts,status,source_revision,approved_at")
        .eq("article_id", current!.id);
      if (error) throw error;
      return (data ?? []) as ArticleTranslation[];
    },
  });

  const [language, setLanguage] = useState<ArticleLanguage>("en");
  const offered = offeredLanguages(translations);
  // The choice is kept while browsing - a doctor working in Hindi stays in
  // Hindi - but only while it is still on offer. An article without that
  // translation, or an approval withdrawn while this is open, falls back to
  // English rather than showing the previous article's words.
  const shownLanguage: ArticleLanguage = offered.includes(language) ? language : "en";
  // The app's own faces carry no Devanagari; without this the page is tofu.
  useEffect(() => { ensureLanguageFont(shownLanguage); }, [shownLanguage]);
  const shownArticle = useMemo(
    () => (current ? articleInLanguage(current, translations, shownLanguage) : null),
    [current, translations, shownLanguage],
  );

  const print = () => {
    if (!current || !shownArticle) return;
    const tab = reserveTab();
    // handoutHeading, not `serviceName || current.title`: the service name
    // belongs to the article this viewer was opened on, and the doctor may have
    // browsed past it. See src/lib/patientHandout.ts.
    //
    // serviceName is an English string, so it is offered as the heading only
    // for the English sheet - otherwise the one line at the top of a Hindi
    // handout comes out in English.
    void printPatientHandout(
      shownArticle as KnowledgeArticle,
      {
        serviceName: handoutHeading(shownArticle, article, shownLanguage === "en" ? serviceName : undefined),
        language: shownLanguage,
      },
      tab,
    ).catch((e) => toast.error(e instanceof Error ? e.message : "The handout could not be prepared"));
  };

  const close = (next: boolean) => {
    if (!next) { setShown(null); setBrowsing(false); }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        /* Full bleed. The shared dialog is built for a centred panel - it caps
           height at 92dvh, insets the width, rounds and pads - so each of
           those is undone here rather than by changing the primitive every
           other dialog in the app uses. `[&>button]:hidden` removes that
           component's own small X, which is a direct child; the Close button
           in the header below is nested, and is the one a patient can see. */
        className="grid h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none border-0 p-0 left-0 top-0 [&>button]:hidden"
        data-testid="patient-article-viewer"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {/* The hero below carries the title at full size. Repeating it here
                an inch above itself read as a mistake, so the bar keeps only
                what the hero does not say - and the dialog still has its
                accessible name, which Radix requires and a screen reader
                announces on open. */}
            <DialogTitle className="sr-only">{current?.title ?? "Patient information"}</DialogTitle>
            <ClinicMark />
            <DialogDescription className="hidden truncate border-l pl-3 text-sm font-medium text-muted-foreground sm:block">
              {serviceName && serviceName !== current?.title ? `${serviceName} · ` : ""}Written for patients
            </DialogDescription>
          </div>
          {/* On a phone the three labels together are wider than the screen,
              and Close was the one that fell off the edge. Below sm the two
              secondary actions keep their icon and lose their words; Close
              keeps both, because it is the one somebody needs to find in a
              hurry with a patient watching. */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {!browsing && (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setBrowsing(true)} aria-label="See other articles">
                <Library className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">See other articles</span>
              </Button>
            )}
            {/* Offered only when there is more than English to offer, and not
                over the library - a language picker above a grid of other
                articles changes something that is not on the screen. */}
            {ready && !browsing && offered.length > 1 && (
              <Select value={shownLanguage} onValueChange={(v) => isArticleLanguage(v) && setLanguage(v)}>
                <SelectTrigger className="h-9 w-[140px] gap-1.5" aria-label="Language" data-testid="article-language">
                  <Languages className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {offered.map((l) => (
                    <SelectItem key={l} value={l} style={{ fontFamily: LANGUAGE_FONT_STACK[l] || undefined }}>
                      {LANGUAGE_LABELS[l]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {ready && !browsing && (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={print} aria-label="Print handout">
                <Printer className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">Print handout</span>
              </Button>
            )}
            <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => close(false)}>
              <X className="h-4 w-4" aria-hidden /> Close
            </Button>
          </div>
        </header>

        <div className="overflow-y-auto bg-background">
          {browsing ? (
            <OtherArticles
              currentId={current?.id ?? ""}
              age={age}
              gender={gender}
              onBack={() => setBrowsing(false)}
              onPick={(a) => { setShown(a); setBrowsing(false); }}
            />
          ) : !current || !ready ? (
            <NothingToShow onWrite={onWritePatientVersion} />
          ) : (
            /* Set on the article, not the dialog, so the clinic's own header
               keeps its typeface while the body takes the language's. */
            <div style={{ fontFamily: LANGUAGE_FONT_STACK[shownLanguage] || undefined }} lang={shownLanguage}>
              <PatientArticleBody article={shownArticle ?? current} language={shownLanguage} />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
