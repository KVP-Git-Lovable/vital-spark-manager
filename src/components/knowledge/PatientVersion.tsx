import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  articleInLanguage, ensureLanguageFont, isArticleLanguage, LANGUAGE_FONT_STACK,
  LANGUAGE_LABELS, offeredLanguages, type ArticleLanguage, type ArticleTranslation,
} from "@/lib/articleLanguage";
import { ageInYears, type KnowledgeArticle } from "@/lib/knowledge";

/** Enough of an article to open its patient version and name it. */
export interface PatientVersionTarget { id: string; title: string }

/**
 * The patient version of a knowledge article: the screen the monitor gets
 * turned round to.
 *
 * ── Why this is a component and not just a page ──
 *
 * It is reached two ways. Normally "Show patient version" opens it as a real
 * tab, so the doctor can leave it beside the consult or put it on the second
 * screen. Inside the Lovable editor's preview panel a tab CANNOT carry the
 * sign-in - the session there is mirrored into the partitioned third-party
 * storage bucket a new top-level tab does not read, and the popup inherits the
 * iframe's sandbox, where localStorage throws - so there it opens in place.
 *
 * In place used to mean PatientArticleViewer, a dialog written before this
 * screen existed, whose header has only "See other articles" and "Print
 * handout". The language dropdown and Send on WhatsApp quietly disappeared in
 * the preview and nobody could see why. One component, used both ways, is the
 * only way that cannot happen again - so the route and the in-place dialog now
 * render exactly this.
 *
 * ── Why it still owns its queries ──
 *
 * It can be opened cold from a bookmark or a link, so it fetches the article
 * itself rather than being handed one. `select("*")`, as the staff article page
 * does: PatientArticleBody reads patient_summary, patient_facts, resources,
 * cover_image_path and service_id, and naming them individually here would be
 * one more list to forget a column from - a mistake a mocked test cannot see.
 */
export function PatientVersion({
  articleId, serviceName, patientId, onClose, onPickArticle,
}: {
  articleId: string;
  /** The booked service, so the heading is the name the patient recognises. */
  serviceName?: string;
  /** Who is in the room, so the sheet can be sent to them. */
  patientId?: string;
  /** Given only when this is an overlay: adds the Close the route has no use for. */
  onClose?: () => void;
  /** What picking from the library does - navigate on the route, swap in place. */
  onPickArticle?: (article: PatientVersionTarget) => void;
}) {
  const [sending, setSending] = useState(false);
  /** Browsing the library instead of reading this article. */
  const [browsing, setBrowsing] = useState(false);

  const { data: article, isLoading, error } = useQuery({
    queryKey: ["knowledge", "article", articleId],
    enabled: !!articleId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("knowledge_articles")
        .select("*")
        .eq("id", articleId)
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
    queryKey: ["knowledge", "translations", articleId],
    enabled: !!articleId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("knowledge_article_translations")
        .select("id,language,title,patient_summary,patient_facts,status,source_revision,approved_at")
        .eq("article_id", articleId);
      if (error) throw error;
      return (data ?? []) as ArticleTranslation[];
    },
  });

  /**
   * The patient in the room, for the library's "Suited to this patient" split.
   *
   * Only their age and gender, and only when there is a patient at all - with
   * nobody in the room the library drops those headings rather than guessing.
   * Same two columns the clinical panel reads.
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
  // withdraw an approval while this is open. Fall back rather than render from
  // a translation that is no longer approved.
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

      const path = handoutStoragePath(article.id, shownLanguage, article.title);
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
    <div className="flex min-h-full flex-col bg-background">
      {/* Pinned only as an overlay. A tab is closed with the browser's own
          chrome, but here Close is the only way out, and scrolling it off the
          top of a full-screen article strands whoever is reading. The route
          keeps the header in normal flow, exactly as it was. */}
      <header className={`flex flex-wrap items-center justify-between gap-3 border-b bg-background px-4 py-3 sm:px-6${onClose ? " sticky top-0 z-10" : ""}`}>
        <div className="flex min-w-0 items-center gap-3">
          <ClinicMark />
          <p className="hidden truncate border-l pl-3 text-sm font-medium text-muted-foreground sm:block">
            {serviceName && serviceName !== article?.title ? `${serviceName} · ` : ""}Written for patients
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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
          {/* A tab is closed with the browser's own X. An overlay has to offer
              one, and it keeps its word at every width: it is what somebody
              needs to find in a hurry with a patient watching. */}
          {onClose && (
            <Button variant="ghost" size="sm" className="gap-1.5" data-testid="close-patient-version" onClick={onClose}>
              <X className="h-4 w-4" aria-hidden /> Close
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
            onPick={(a) => { setBrowsing(false); onPickArticle?.(a); }}
          />
        ) : isLoading ? (
          <AppLoadingScreen />
        ) : error ? (
          <p className="p-8 text-sm text-destructive">{(error as Error).message}</p>
        ) : !ready || !shown ? (
          /* Deliberately plain, and deliberately says nothing clinical: this
             can be open with a patient looking at it. */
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

/**
 * The same screen, full-bleed over the app, for where a tab cannot be used.
 *
 * The shared dialog is built for a centred panel - it caps height at 92dvh,
 * insets the width, rounds and pads - so each of those is undone here rather
 * than by changing the primitive every other dialog in the app uses.
 * `[&>button]:hidden` removes that component's own small X, which is a direct
 * child; the Close in the header above is nested, and is the one a patient can
 * see.
 */
export function PatientVersionDialog({
  article, open, onOpenChange, patientId, onPickArticle,
}: {
  article: PatientVersionTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId?: string;
  onPickArticle?: (article: PatientVersionTarget) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        /* `block`, overriding the primitive's `grid`. A single grid row of
           minmax(0,1fr) is exactly the container's height, so a long article
           was clipped by the row instead of overflowing it: scrollHeight came
           back equal to clientHeight and there was nothing to scroll. In
           normal flow the child grows past 100dvh and this box scrolls. */
        className="block h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 gap-0 overflow-y-auto rounded-none border-0 p-0 sm:p-0 left-0 top-0 [&>button]:hidden"
        data-testid="patient-version-dialog"
        /* The screen describes itself: the hero, the summary and the fact
           cards are the description. Radix otherwise warns that one is
           missing, and this is its documented way of saying "on purpose". */
        aria-describedby={undefined}
      >
        {/* Radix requires an accessible name, and a screen reader announces it
            on open. Visually the hero below carries the title at full size, so
            repeating it would read as a mistake. */}
        <DialogTitle className="sr-only">{article?.title ?? "Patient information"}</DialogTitle>
        {article && (
          <PatientVersion
            articleId={article.id}
            serviceName={article.title}
            patientId={patientId}
            onClose={() => onOpenChange(false)}
            onPickArticle={onPickArticle}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
