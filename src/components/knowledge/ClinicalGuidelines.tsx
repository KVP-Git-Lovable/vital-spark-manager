import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, ChevronDown, Copy, ExternalLink, Printer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ageInYears, matchesDemographics, patientVersionUrl, targetLabel, type KnowledgeArticle } from "@/lib/knowledge";
import { useKnowledgeCategories, useKnowledgeStats } from "@/hooks/useKnowledge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArticleContent } from "./ArticleContent";
import { ArticleEngagement, EngagementMeter } from "./ArticleEngagement";
import { patientSummaryIsPublic } from "@/lib/patientSummary";
import { printPatientHandout } from "@/lib/patientHandout";
import { reserveTab } from "@/lib/newTab";
import { isEmbedded } from "@/lib/embeddedPreview";
import { PatientVersionDialog, type PatientVersionTarget } from "./PatientVersion";
import { Link } from "@/lib/router-compat";

interface Props { patientId: string; serviceIds?: (string | null)[]; serviceNames?: string[]; onCopyCare?: (text: string, serviceId: string) => void; }
export function ClinicalGuidelines({ patientId, serviceIds = [], serviceNames = [], onCopyCare }: Props) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  /** The article being shown to the patient here, rather than in a tab. Only
   *  ever set inside the Lovable editor's preview panel - see below. */
  const [showingHere, setShowingHere] = useState<PatientVersionTarget | null>(null);
  const ids = [...new Set(serviceIds.filter((id): id is string => !!id))].sort();
  const names = [...new Set(serviceNames.filter(Boolean).map((s) => s.trim()))].sort();
  const { data: categories = [] } = useKnowledgeCategories();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["knowledge", "match", patientId, ids, names], enabled: !!patientId, queryFn: async () => {
    const { data: patient, error: patientError } = await supabase.from("patients").select("date_of_birth,gender").eq("id", patientId).single();
    if (patientError) throw patientError;
    const resolved = new Set(ids);
    if (names.length) {
      const { data: services, error } = await supabase.from("services").select("id").in("name", names);
      if (error) throw error;
      services?.forEach((s) => resolved.add(s.id));
    }
    if (!resolved.size) return { articles: [], age: ageInYears(patient.date_of_birth), gender: patient.gender };
    const { data: articles, error } = await supabase.from("knowledge_articles").select("*").in("service_id", [...resolved]).is("deleted_at", null).eq("status", "published").eq("is_active", true).order("is_critical", { ascending: false }).order("title");
    if (error) throw error;
    const age = ageInYears(patient.date_of_birth);
    return { articles: (articles || []).filter((a) => matchesDemographics(a, age, patient.gender)), age, gender: patient.gender };
  }});
  const matches = data?.articles.filter((a) => categories.some((c) => c.id === a.category_id && c.is_active)) || [];
  const { data: stats = [] } = useKnowledgeStats(matches.map((a) => a.id));

  /**
   * Open the patient version - in a tab where a tab can carry the session, and
   * in place where it cannot.
   *
   * In the clinic's own browser (and in the preview opened top-level in its own
   * tab) `window.open` is right: same origin, same localStorage, so the new tab
   * is already signed in. The URL is known synchronously here, so it is
   * window.open and NOT reserveTab - newTab.ts:37-40 says plainly that a
   * reserved tab is only for a URL that is not known until after an await,
   * because its navigate() disowns the window first and can fail silently.
   *
   * Inside the Lovable editor's preview panel neither of those holds. The
   * session there is brokered to the iframe and mirrored into the PARTITIONED
   * third-party storage bucket, which a new top-level tab does not read; and
   * the popup inherits the iframe's sandbox, so it gets an opaque origin where
   * localStorage throws outright. The tab therefore opens signed out, every
   * time, and no storage change fixes it - embeddedPreview.ts documents the
   * same sandbox inheritance for the WhatsApp button. So in the preview the
   * patient view opens full screen in place.
   *
   * In place renders the SAME component the tab does. It first reached for
   * PatientArticleViewer, written before that screen existed, whose header
   * carries only "See other articles" and "Print handout" - so the language
   * dropdown and Send on WhatsApp quietly disappeared in the preview, with
   * nothing to say why.
   */
  const openPatientVersion = (article: PatientVersionTarget) => {
    if (isEmbedded()) { setShowingHere(article); return; }
    window.open(patientVersionUrl(article, patientId), "_blank", "noopener,noreferrer");
  };
  return <section className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
    <h2 className="font-semibold flex items-center gap-2"><BookOpen className="h-4 w-4 text-primary" />Clinical Guidelines <Badge variant="secondary">{matches.length}</Badge></h2>
    {isLoading ? <p className="text-sm text-muted-foreground">Loading guidelines…</p> : error ? <div><p className="text-sm text-destructive">{error.message}</p><Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button></div> : <>
      {(data?.age === null || !data?.gender) && <p className="text-xs text-warning">Patient age or gender is not recorded. Only eligible general guidelines are shown.</p>}
      {matches.some((a) => a.is_critical) && <div role="alert" className="border-l-4 border-destructive bg-destructive/10 p-3 text-sm"><p className="font-semibold flex items-center gap-2"><AlertTriangle className="h-4 w-4" />Critical safety review</p>{matches.filter((a) => a.is_critical).map((a) => <p key={a.id} className="mt-1">{a.title} — {a.summary}</p>)}</div>}
      {!matches.length && <p className="text-sm text-muted-foreground">No published guidelines match this service and patient.</p>}
      <div className="grid gap-4">
        {matches.map((a) => {
          const addCare = ids.includes(a.service_id) ? onCopyCare : undefined;
          const open = opened.has(a.id);
          /* Re-asked per article rather than assumed from this panel's query,
             which already filters to published and active. A future change to
             that query must not quietly open the patient view. */
          const hasPatientView = patientSummaryIsPublic(a);
          const toggleClinical = () => setOpened((previous) => {
            const next = new Set(previous);
            if (next.has(a.id)) next.delete(a.id); else next.add(a.id);
            return next;
          });

          return <div key={a.id} className="min-w-0 rounded-lg border bg-card p-4 text-card-foreground">
            <div className="flex min-w-0 items-start justify-between gap-3">
              {/* The title IS the patient view.
                  It used to be a <summary>: one click expanded the clinical
                  protocol, and a second, on a button inside it, finally turned
                  the screen round. Two clicks and a wall of clinical text in
                  between, with a patient waiting. The clinical detail is still
                  here, behind its own control - a doctor reads that before the
                  consult, not during it. */}
              <button
                type="button"
                data-testid="patient-view-toggle"
                className="min-w-0 flex-1 break-words text-left text-sm font-medium transition-colors hover:text-primary motion-reduce:transition-none"
                onClick={() => (hasPatientView ? openPatientVersion(a) : toggleClinical())}
              >
                {a.title}
                {a.is_critical && <Badge variant="destructive" className="ml-2">Critical</Badge>}
              </button>
              {/* The same destination, said out loud. The title alone works for
                  somebody who already knows it does; a named button is what
                  tells everybody else the patient version exists at all. */}
              {hasPatientView && (
                <Button
                  size="sm" variant="outline"
                  data-testid="show-patient-version"
                  className="h-auto shrink-0 gap-1.5 px-2 py-1 text-xs"
                  onClick={() => openPatientVersion(a)}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">Show patient version</span>
                  <span className="sr-only sm:hidden">Show patient version</span>
                </Button>
              )}
              <Button
                size="sm" variant="ghost" aria-expanded={open}
                className="h-auto shrink-0 gap-1.5 px-2 py-1 text-xs text-muted-foreground"
                onClick={toggleClinical}
              >
                <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
                {/* The panel is narrow inside the prescription dialog, and a
                    long article title needs the room more than this label
                    does. Below sm the chevron speaks for itself; the
                    accessible name stays either way. */}
                <span className="hidden sm:inline">Clinical detail</span>
                <span className="sr-only sm:hidden">Clinical detail</span>
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{categories.find((c) => c.id === a.category_id)?.name} · {targetLabel(a)}</p>
            {a.summary && <p className="mt-2 text-sm break-words">{a.summary}</p>}
            <div className="mt-2"><EngagementMeter stats={stats.find((s) => s.article_id === a.id)} /></div>
            {open && <div className="space-y-4 mt-3">
              <Button asChild size="sm" variant="link" className="p-0 h-auto"><Link to={`/knowledge/${a.id}`}>Open in Knowledge Master</Link></Button>
              {hasPatientView && <Button size="sm" variant="outline" onClick={() => {
                // reserveTab FIRST, in the click itself - see src/lib/newTab.ts.
                const tab = reserveTab();
                void printPatientHandout(a, { serviceName: a.title }, tab).catch((e) => toast.error((e as Error).message));
              }}><Printer className="h-3.5 w-3.5 mr-2" />Print handout</Button>}
              <ArticleContent article={a} />
              {a.pre_post_care && <Button size="sm" variant="outline" onClick={async () => {
                try { if (addCare) { addCare(a.pre_post_care, a.service_id); toast.success("Care added to prescription notes. Review before saving."); } else { await navigator.clipboard.writeText(a.pre_post_care); toast.success("Care instructions copied"); } } catch { toast.error("Could not copy care instructions"); }
              }}><Copy className="h-3.5 w-3.5 mr-2" />{addCare ? "Add care to prescription notes" : "Copy care instructions"}</Button>}
              <ArticleEngagement articleId={a.id} />
            </div>}
          </div>;
        })}
      </div>
    </>}
    {/* Only ever mounted in the editor's preview panel, where a tab cannot
        carry the session - and literally the screen the tab shows, down to
        Send on WhatsApp, which needs the patient this panel already knows.
        Picking another article swaps it here rather than navigating, which
        would take the prescription out from under the doctor. */}
    <PatientVersionDialog
      article={showingHere}
      open={!!showingHere}
      onOpenChange={(next) => { if (!next) setShowingHere(null); }}
      patientId={patientId}
      onPickArticle={setShowingHere}
    />
  </section>;
}