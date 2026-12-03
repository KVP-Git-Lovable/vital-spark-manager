import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router-dom";
import { Languages, Printer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ClinicMark, PatientArticleBody } from "@/components/knowledge/PatientArticleViewer";
import { patientSummaryIsPublic } from "@/lib/patientSummary";
import { handoutHeading, printPatientHandout } from "@/lib/patientHandout";
import { reserveTab } from "@/lib/newTab";
import { AppLoadingScreen } from "@/components/shared/AppLoadingScreen";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  articleInLanguage, ensureLanguageFont, isArticleLanguage, LANGUAGE_FONT_STACK,
  LANGUAGE_LABELS, offeredLanguages, type ArticleLanguage, type ArticleTranslation,
} from "@/lib/articleLanguage";
import type { KnowledgeArticle } from "@/lib/knowledge";

/**
 * The patient version of a knowledge article, on its own page.
 *
 * It used to be a dialog forced to h-[100dvh] w-screen on top of the procedure
 * dialog - a page in everything but address. That meant it could not be left
 * open beside the consult, could not be reopened, and could not be put on a
 * second screen. This is the same thing with a URL.
 *
 * ── Why it sits outside AppLayout ──
 *
 * The doctor turns the monitor round. A sidebar listing Billing, Expenses,
 * Leave Management and twenty other clinic tools is not what should be facing
 * a patient, so this route is registered beside the portal's rather than
 * inside the staff shell.
 *
 * ── But it is still staff-only ──
 *
 * Clinic data is staff-only at the database: every RLS-enabled table carries
 * the RESTRICTIVE signed_in_must_be_staff policy, so an anonymous visitor on
 * this URL would get a page with nothing in it anyway. ProtectedRoute makes
 * that honest - and gives the loading state the shared AppLoadingScreen rather
 * than a white page, which is the rule for anything that waits on sign-in.
 *
 * The article is fetched with select("*"), as the staff article page does.
 * PatientArticleBody reads patient_summary, patient_facts, resources,
 * cover_image_path and service_id; naming them individually here would be one
 * more list to forget a column from, and a mocked test cannot see that mistake.
 */
export default function PatientArticlePage() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  /** The booked service, so the heading is the name the patient recognises. */
  const serviceName = params.get("service")?.trim() || undefined;

  const { data: article, isLoading, error } = useQuery({
    queryKey: ["knowledge", "article", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("knowledge_articles")
        .select("*")
        .eq("id", id as string)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      return (data as KnowledgeArticle) ?? null;
    },
  });

  /**
   * The approved translations. Drafts are not merely filtered out here - the
   * table's SELECT policy hides them from everyone but the doctors doing the
   * reviewing, so a nurse opening this page cannot be served one at all.
   */
  const { data: translations = [] } = useQuery({
    queryKey: ["knowledge", "translations", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("knowledge_article_translations")
        .select("id,language,title,patient_summary,patient_facts,status,source_revision,approved_at")
        .eq("article_id", id as string);
      if (error) throw error;
      return (data ?? []) as ArticleTranslation[];
    },
  });

  const [language, setLanguage] = useState<ArticleLanguage>("en");
  const offered = offeredLanguages(translations);
  // A language that was on offer a moment ago can stop being one - a doctor can
  // withdraw an approval while this tab is open. Fall back rather than render
  // from a translation that is no longer approved.
  const shownLanguage: ArticleLanguage = offered.includes(language) ? language : "en";

  useEffect(() => { ensureLanguageFont(shownLanguage); }, [shownLanguage]);

  const ready = !!article && patientSummaryIsPublic(article);
  const shown = article ? articleInLanguage(article, translations, shownLanguage) : null;

  const print = () => {
    if (!shown) return;
    // reserveTab FIRST, in the click itself - see src/lib/newTab.ts.
    const tab = reserveTab();
    void printPatientHandout(
      shown,
      { serviceName: handoutHeading(shown, shown, shownLanguage === "en" ? serviceName : undefined) },
      tab,
    ).catch((e) => toast.error(e instanceof Error ? e.message : "The handout could not be prepared"));
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <ClinicMark />
          <p className="hidden truncate border-l pl-3 text-sm font-medium text-muted-foreground sm:block">
            {serviceName && serviceName !== article?.title ? `${serviceName} · ` : ""}Written for patients
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Offered only when there is more than English to offer. A dropdown
              with one item in it is a control that does nothing. */}
          {ready && offered.length > 1 && (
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
          {ready && (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={print} aria-label="Print handout">
              <Printer className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">Print handout</span>
            </Button>
          )}
        </div>
      </header>

      <main
        className="flex-1"
        data-testid="patient-article-page"
        /* The app's own faces carry no Kannada or Malayalam at all, and a
           browser with no fallback draws tofu boxes. Set on the article, not
           on the page, so the clinic's own header keeps its typeface. */
        style={{ fontFamily: LANGUAGE_FONT_STACK[shownLanguage] || undefined }}
        lang={shownLanguage}
      >
        {isLoading ? (
          <AppLoadingScreen />
        ) : error ? (
          <p className="p-8 text-sm text-destructive">{(error as Error).message}</p>
        ) : !ready || !shown ? (
          /* Deliberately plain, and deliberately says nothing clinical: this
             page can be open with a patient looking at it. */
          <p className="p-8 text-sm text-muted-foreground">
            There is no patient version of this article yet.
          </p>
        ) : (
          <PatientArticleBody article={shown} />
        )}
      </main>
    </div>
  );
}
