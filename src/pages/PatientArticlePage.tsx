import { useQuery } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ClinicMark, PatientArticleBody } from "@/components/knowledge/PatientArticleViewer";
import { patientSummaryIsPublic } from "@/lib/patientSummary";
import { handoutHeading, printPatientHandout } from "@/lib/patientHandout";
import { reserveTab } from "@/lib/newTab";
import { AppLoadingScreen } from "@/components/shared/AppLoadingScreen";
import { Button } from "@/components/ui/button";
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

  const ready = !!article && patientSummaryIsPublic(article);

  const print = () => {
    if (!article) return;
    // reserveTab FIRST, in the click itself - see src/lib/newTab.ts.
    const tab = reserveTab();
    void printPatientHandout(
      article,
      { serviceName: handoutHeading(article, article, serviceName) },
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
        {ready && (
          <Button variant="outline" size="sm" className="gap-1.5" onClick={print} aria-label="Print handout">
            <Printer className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">Print handout</span>
          </Button>
        )}
      </header>

      <main className="flex-1" data-testid="patient-article-page">
        {isLoading ? (
          <AppLoadingScreen />
        ) : error ? (
          <p className="p-8 text-sm text-destructive">{(error as Error).message}</p>
        ) : !ready ? (
          /* Deliberately plain, and deliberately says nothing clinical: this
             page can be open with a patient looking at it. */
          <p className="p-8 text-sm text-muted-foreground">
            There is no patient version of this article yet.
          </p>
        ) : (
          <PatientArticleBody article={article} />
        )}
      </main>
    </div>
  );
}
