import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Languages, Loader2, Save, Sparkles, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { translateArticle, type ArticleTranslationProposal } from "@/lib/knowledgeAi";
import {
  ensureLanguageFont, handoutLabels, LANGUAGE_FONT_STACK, LANGUAGE_NAMES, TRANSLATED_LANGUAGES,
  translationIsBehind, type ArticleLanguage, type ArticleTranslation,
} from "@/lib/articleLanguage";
import { factCards, patientFacts } from "@/lib/patientSummary";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import type { KnowledgeArticle } from "@/lib/knowledge";

/**
 * Translating an article's patient version, and approving the result.
 *
 * ── Why approval is a separate, deliberate click ──
 *
 * The doctor approving a Kannada translation may not read Kannada. That is the
 * whole risk of this feature, and it is why the model is told to translate and
 * nothing else, why web search is off for it, and why the result is a draft
 * that a person has to look at and then approve. Until somebody does, the
 * patient-facing page is not even offered the language - enforced here, and
 * again by the table's SELECT policy, which hides drafts from everyone except
 * the people doing the reviewing.
 *
 * ── Translate, save, approve: three steps on purpose ──
 *
 * Translating costs the clinic credits and produces nothing durable. Saving
 * writes a draft. Approving is what lets a patient see it. Collapsing them
 * would mean one accidental click could put unreviewed clinical instructions
 * in front of somebody in a language nobody in the room can check.
 */

const STREAM_UNAVAILABLE = "Translation is unavailable";

export function ArticleTranslations({ article }: { article: KnowledgeArticle }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<ArticleLanguage | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<ArticleLanguage, ArticleTranslationProposal>>>({});
  /** One run at a time. Every call costs the clinic credits. */
  const running = useRef(false);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["knowledge", "translations", article.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("knowledge_article_translations")
        .select("id,language,title,patient_summary,patient_facts,status,source_revision,approved_at,model")
        .eq("article_id", article.id);
      if (error) throw error;
      return (data ?? []) as ArticleTranslation[];
    },
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["knowledge", "translations", article.id] });
  };

  const translate = async (language: ArticleLanguage) => {
    if (running.current) return;
    running.current = true;
    setBusy(language);
    ensureLanguageFont(language);
    try {
      const proposal = await translateArticle(
        article.id,
        language as "kn" | "ml" | "hi",
        new AbortController().signal,
      );
      setDrafts((d) => ({ ...d, [language]: proposal }));
      toast.success(`${LANGUAGE_NAMES[language]} draft ready — read it before you approve it`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : STREAM_UNAVAILABLE);
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  const save = async (language: ArticleLanguage) => {
    const draft = drafts[language];
    if (!draft) return;
    setBusy(language);
    try {
      // Saving always lands as a draft, never as an approval - including when
      // it overwrites a row that was approved before. New words have not been
      // read by anybody yet.
      const { error } = await supabase
        .from("knowledge_article_translations")
        .upsert({
          article_id: article.id,
          language,
          title: draft.title,
          patient_summary: draft.patient_summary,
          patient_facts: (draft.patient_facts ?? {}) as never,
          source_revision: draft.source_revision,
          model: draft.model,
          status: "draft",
          approved_by: null,
          approved_at: null,
          updated_at: new Date().toISOString(),
        }, { onConflict: "article_id,language" });
      if (error) throw error;
      setDrafts((d) => ({ ...d, [language]: undefined }));
      refresh();
      toast.success(`${LANGUAGE_NAMES[language]} saved as a draft`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the translation");
    } finally {
      setBusy(null);
    }
  };

  const setStatus = async (row: ArticleTranslation, status: "draft" | "approved") => {
    setBusy(row.language as ArticleLanguage);
    try {
      const { data: me } = await supabase.auth.getUser();
      const { error } = await supabase
        .from("knowledge_article_translations")
        .update({
          status,
          approved_by: status === "approved" ? me.user?.id ?? null : null,
          approved_at: status === "approved" ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id as string);
      if (error) throw error;
      refresh();
      toast.success(
        status === "approved"
          ? `${LANGUAGE_NAMES[row.language as ArticleLanguage]} is now shown to patients`
          : `${LANGUAGE_NAMES[row.language as ArticleLanguage]} is back to a draft and no longer shown`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change the approval");
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading translations…</p>;

  return (
    <div className="space-y-4" data-testid="article-translations">
      <p className="text-sm text-muted-foreground">
        The patient version in the languages this clinic's patients read. A translation is shown to
        patients only after a doctor approves it.
      </p>

      {TRANSLATED_LANGUAGES.map((language) => {
        const row = rows.find((r) => r.language === language);
        const draft = drafts[language];
        const behind = translationIsBehind(row, article.revision);
        const working = busy === language;

        return (
          <section key={language} className="rounded-lg border p-4" data-testid={`translation-${language}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-medium">
                <Languages className="h-4 w-4 text-primary" aria-hidden />
                {LANGUAGE_NAMES[language]}
                {row?.status === "approved" ? (
                  <Badge variant="secondary">Shown to patients</Badge>
                ) : row ? (
                  <Badge variant="outline">Draft — not shown</Badge>
                ) : (
                  <Badge variant="outline">Not translated</Badge>
                )}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" disabled={working} onClick={() => translate(language)}>
                  {working && !draft ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    : <Sparkles className="mr-2 h-4 w-4" aria-hidden />}
                  {row ? "Translate again" : "Translate"}
                </Button>
                {draft && (
                  <Button size="sm" disabled={working} onClick={() => save(language)} data-testid={`save-${language}`}>
                    <Save className="mr-2 h-4 w-4" aria-hidden />Save as draft
                  </Button>
                )}
                {row && row.status !== "approved" && !draft && (
                  <Button size="sm" disabled={working} onClick={() => setStatus(row, "approved")} data-testid={`approve-${language}`}>
                    <Check className="mr-2 h-4 w-4" aria-hidden />Approve for patients
                  </Button>
                )}
                {row?.status === "approved" && !draft && (
                  <Button size="sm" variant="outline" disabled={working} onClick={() => setStatus(row, "draft")}>
                    <Undo2 className="mr-2 h-4 w-4" aria-hidden />Withdraw
                  </Button>
                )}
              </div>
            </div>

            {behind && !draft && (
              <p className="mt-3 flex items-start gap-2 text-sm text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                The English has been edited since this was approved. Patients still see this
                translation — translate again when you can.
              </p>
            )}

            {(draft || row) && (
              /* Side by side, because that is the only way a reviewer who does
                 not read the script can check the shape of it: same number of
                 paragraphs, same number of do's, same numbers in the facts. */
              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <div>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">English</p>
                  <Textarea readOnly value={article.patient_summary ?? ""} className="min-h-[180px] text-sm" />
                  <FactLine facts={article.patient_facts} />
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {LANGUAGE_NAMES[language]}{draft ? " — unsaved draft" : ""}
                  </p>
                  <Textarea
                    readOnly
                    value={(draft ?? row)?.patient_summary ?? ""}
                    className="min-h-[180px] text-sm"
                    style={{ fontFamily: LANGUAGE_FONT_STACK[language] }}
                    lang={language}
                  />
                  <FactLine facts={(draft ?? row)?.patient_facts} language={language} />
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The fact cards as one line, so the two columns can be compared at a glance. */
function FactLine({ facts, language }: { facts: unknown; language?: ArticleLanguage }) {
  // The VALUES come translated from the article; the LABELS are the app's own
  // words and have to be looked up, or the line reads "Downtime: आराम का समय
  // लगता है" - half English on a screen whose whole purpose is to show the
  // reviewer what the patient will see. The handout and the patient viewer
  // already do this; this editor was the one place that did not.
  const t = language ? handoutLabels(language) : null;
  const cards = factCards(patientFacts(facts))
    .map((c) => ({ ...c, label: t?.facts[c.key] ?? c.label }));
  if (!cards.length) return null;
  return (
    <p
      className="mt-1.5 text-xs text-muted-foreground"
      style={language ? { fontFamily: LANGUAGE_FONT_STACK[language] } : undefined}
      lang={language}
    >
      {cards.map((c) => `${c.label}: ${c.value}`).join(" · ")}
    </p>
  );
}
