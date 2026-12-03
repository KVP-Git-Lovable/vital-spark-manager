import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { BookOpen, Languages, Loader2, MessageCircle, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ClinicMark, OtherArticles, PatientArticleBody } from "@/components/knowledge/PatientArticleViewer";
import { patientSummaryIsPublic } from "@/lib/patientSummary";
import { handoutExtras, handoutHeading, patientHandoutHtml, printPatientHandout } from "@/lib/patientHandout";
import { handoutPdfFromHtml, handoutStoragePath } from "@/lib/handoutPdf";
import { reserveTab } from "@/lib/newTab";
import { AppLoadingScreen } from "@/components/shared/AppLoadingScreen";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  articleInLanguage, ensureLanguageFont, isArticleLanguage, LANGUAGE_FONT_STACK,
  LANGUAGE_LABELS, offeredLanguages, type ArticleLanguage, type ArticleTranslation,
} from "@/lib/articleLanguage";
import { ageInYears, patientVersionUrl, type KnowledgeArticle } from "@/lib/knowledge";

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
  /** Who is in the room, so the sheet can be sent to them. */
  const patientId = params.get("patient")?.trim() || undefined;
  const [sending, setSending] = useState(false);
  /** Browsing the library instead of reading this article. */
  const [browsing, setBrowsing] = useState(false);
  const navigate = useNavigate();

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

  /**
   * The patient in the room, for the library's "Suited to this patient" split.
   *
   * Only their age and gender, and only when the URL carries a patient at all -
   * with nobody in the room the library drops those headings rather than
   * guessing. Same two columns the clinical panel reads.
   */
  const { data: patient } = useQuery({
    queryKey: ["knowledge", "patient-demographics", patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("patients")
        .select("date_of_birth,gender")
        .eq("id", patientId as string)
        .maybeSingle();
      if (error) throw error;
      return data;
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

  const heading = shown
    ? handoutHeading(shown, shown, shownLanguage === "en" ? serviceName : undefined)
    : "";

  const print = () => {
    if (!shown) return;
    // reserveTab FIRST, in the click itself - see src/lib/newTab.ts.
    const tab = reserveTab();
    void printPatientHandout(shown, { serviceName: heading, language: shownLanguage }, tab)
      .catch((e) => toast.error(e instanceof Error ? e.message : "The handout could not be prepared"));
  };

  /**
   * Build the sheet, publish it, and send it.
   *
   * The PDF is keyed by article and language and upserted, so the second
   * patient having the same treatment reuses the first one's file. It is built
   * fresh each time anyway - the article may have been edited since - which
   * costs a few seconds and keeps the clinic from ever sending a stale sheet.
   */
  const share = async () => {
    if (!shown || !article || !patientId) return;
    setSending(true);
    try {
      const extras = await handoutExtras(article);
      const html = patientHandoutHtml(shown, {
        ...extras, serviceName: heading, language: shownLanguage,
      });
      const { blob } = await handoutPdfFromHtml(html);

      const path = handoutStoragePath(article.id, shownLanguage);
      const { error: uploadError } = await supabase.storage
        .from("handouts")
        .upload(path, blob, { contentType: "application/pdf", upsert: true });
      if (uploadError) throw uploadError;
      const { data: pub } = supabase.storage.from("handouts").getPublicUrl(path);

      const { data, error: sendError } = await supabase.functions.invoke("send-handout-whatsapp", {
        body: { patient_id: patientId, pdf_url: pub.publicUrl, treatment: heading },
      });
      if (sendError) throw sendError;
      if (!data?.ok) throw new Error(data?.error || "WhatsApp could not accept the handout");
      // Twilio accepting it and Meta delivering it are different things, and
      // the poll in the function is what tells them apart.
      if (data.deliveryError) toast.warning(data.deliveryError);
      else toast.success("Handout sent on WhatsApp");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The handout could not be sent");
    } finally {
      setSending(false);
    }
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
          {/* The one thing the dialog had that this page did not. Picking an
              article navigates rather than swapping state, because a page has
              an address: the doctor can go back to the first one, and a reload
              shows what is on screen. */}
          <Button
            variant={browsing ? "secondary" : "outline"} size="sm" className="gap-1.5"
            data-testid="other-articles" aria-pressed={browsing}
            onClick={() => setBrowsing((was) => !was)}
          >
            {browsing
              ? <X className="h-4 w-4" aria-hidden />
              : <BookOpen className="h-4 w-4" aria-hidden />}
            <span className="hidden sm:inline">{browsing ? "Close library" : "See other articles"}</span>
            <span className="sr-only sm:hidden">{browsing ? "Close library" : "See other articles"}</span>
          </Button>
          {/* The three controls below act on the article, so they go away
              while the library is covering it - a Print handout button over a
              grid of other articles prints something that is not on the
              screen. It also keeps the header to one row on a phone. */}
          {/* Offered only when there is more than English to offer. A dropdown
              with one item in it is a control that does nothing. */}
          {!browsing && ready && offered.length > 1 && (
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
          {/* Offered only when there is a patient in the room to send it to.
              Reached from the knowledge list rather than a consult, there is
              nobody to send to and the button would only fail. */}
          {!browsing && ready && patientId && (
            <Button
              variant="outline" size="sm" className="gap-1.5" disabled={sending}
              onClick={() => void share()} aria-label="Send on WhatsApp" data-testid="share-handout"
            >
              {sending
                ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                : <MessageCircle className="h-4 w-4" aria-hidden />}
              <span className="hidden sm:inline">{sending ? "Sending…" : "Send on WhatsApp"}</span>
            </Button>
          )}
          {!browsing && ready && (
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
        {browsing ? (
          <OtherArticles
            currentId={article?.id ?? ""}
            age={patient ? ageInYears(patient.date_of_birth) : null}
            gender={patient?.gender}
            onBack={() => setBrowsing(false)}
            onPick={(a) => { setBrowsing(false); navigate(patientVersionUrl(a, patientId)); }}
          />
        ) : isLoading ? (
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
          <PatientArticleBody article={shown} language={shownLanguage} />
        )}
      </main>
    </div>
  );
}
