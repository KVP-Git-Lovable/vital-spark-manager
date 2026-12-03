import type { PatientFacts } from "@/lib/patientSummary";

/**
 * Which language a patient is reading the article in.
 *
 * The clinic is in Mangaluru. English is the article itself - what the doctor
 * wrote and what the review history holds - and the other three are
 * translations of its patient version, each one approved by a doctor before
 * any patient sees it.
 *
 * Everything here is pure. The rule that matters - an unapproved translation
 * is never offered to a patient - is enforced twice: here, so the dropdown
 * cannot show one, and in the database, where the SELECT policy hides drafts
 * from everyone except the doctors and admins doing the reviewing. Two
 * independent gates, because this one is a screen that gets turned round.
 */

export const ARTICLE_LANGUAGES = ["en", "kn", "ml", "hi"] as const;
export type ArticleLanguage = (typeof ARTICLE_LANGUAGES)[number];

/** Written in the language itself: somebody choosing Kannada reads Kannada. */
export const LANGUAGE_LABELS: Record<ArticleLanguage, string> = {
  en: "English",
  kn: "ಕನ್ನಡ",
  ml: "മലയാളം",
  hi: "हिन्दी",
};

/** And in English too, for the staff side where the reviewer is working. */
export const LANGUAGE_NAMES: Record<ArticleLanguage, string> = {
  en: "English",
  kn: "Kannada",
  ml: "Malayalam",
  hi: "Hindi",
};

/** The three that are translations. English is the source, not a translation. */
export const TRANSLATED_LANGUAGES = ARTICLE_LANGUAGES.filter(
  (l): l is Exclude<ArticleLanguage, "en"> => l !== "en",
);

export interface ArticleTranslation {
  id?: string;
  language: string;
  title: string;
  patient_summary: string;
  patient_facts: unknown;
  status: string;
  source_revision?: number | null;
  approved_at?: string | null;
}

export function isArticleLanguage(value: unknown): value is ArticleLanguage {
  return typeof value === "string" && (ARTICLE_LANGUAGES as readonly string[]).includes(value);
}

/**
 * A translation is only ready for a patient when a doctor has approved it AND
 * it actually has words in it.
 *
 * The second half is not theoretical: a row is created the moment somebody
 * saves a draft, and an approval that arrived before the text would otherwise
 * hand a patient an empty page with the clinic's logo on it.
 */
export function translationIsApproved(t: ArticleTranslation | null | undefined): boolean {
  return !!t && t.status === "approved" && !!String(t.patient_summary ?? "").trim();
}

/**
 * What the dropdown may offer a patient.
 *
 * English always, because it is the article. Then every approved translation,
 * in the fixed order above rather than whatever order the rows arrived in -
 * a list that reshuffles between articles is a list nobody can learn.
 */
export function offeredLanguages(
  translations: ArticleTranslation[] | null | undefined,
): ArticleLanguage[] {
  const approved = new Set(
    (translations ?? []).filter(translationIsApproved).map((t) => t.language),
  );
  return ARTICLE_LANGUAGES.filter((l) => l === "en" || approved.has(l));
}

/**
 * The article as it should be read in one language.
 *
 * Falls back to English whenever the asked-for language has no approved
 * translation - including when it has a draft. A patient who picked Kannada
 * and gets English has lost nothing; a patient who gets an unreviewed Kannada
 * translation of clinical instructions has.
 */
export function articleInLanguage<
  T extends { title: string; patient_summary: string; patient_facts: PatientFacts | unknown },
>(article: T, translations: ArticleTranslation[] | null | undefined, language: ArticleLanguage): T {
  if (language === "en") return article;
  const match = (translations ?? []).find((t) => t.language === language);
  if (!translationIsApproved(match)) return article;
  return {
    ...article,
    // The English title stands when the translation left it blank, which is
    // better than a headless page.
    title: String(match!.title ?? "").trim() || article.title,
    patient_summary: match!.patient_summary,
    patient_facts: match!.patient_facts,
  };
}

/**
 * Has the English moved on since this translation was approved?
 *
 * Only ever shown to staff. The patient keeps reading the approved text: a
 * translation that is one revision behind is a smaller problem than one no
 * doctor has read.
 */
export function translationIsBehind(
  t: ArticleTranslation | null | undefined,
  articleRevision: number | null | undefined,
): boolean {
  if (!t || typeof articleRevision !== "number") return false;
  if (typeof t.source_revision !== "number") return false;
  return articleRevision > t.source_revision;
}

/**
 * The font stack a script needs.
 *
 * Kannada and Malayalam have no coverage in the app's own display face, and a
 * browser with no fallback draws tofu boxes. Noto is asked for first and the
 * platform's own Indic font takes over if the clinic's network blocks Google
 * Fonts - which it may, and a missing webfont must not cost a patient the page.
 */
export const LANGUAGE_FONT_STACK: Record<ArticleLanguage, string> = {
  en: "",
  kn: "'Noto Sans Kannada', 'Nirmala UI', 'Tunga', sans-serif",
  ml: "'Noto Sans Malayalam', 'Nirmala UI', 'Manjari', sans-serif",
  hi: "'Noto Sans Devanagari', 'Nirmala UI', 'Mangal', sans-serif",
};

/** The Google Fonts family name for a script, or null for English. */
export const LANGUAGE_WEBFONT: Record<ArticleLanguage, string | null> = {
  en: null,
  kn: "Noto Sans Kannada",
  ml: "Noto Sans Malayalam",
  hi: "Noto Sans Devanagari",
};

export function languageFontHref(language: ArticleLanguage): string | null {
  const family = LANGUAGE_WEBFONT[language];
  if (!family) return null;
  return `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:wght@400;500;600&display=swap`;
}

/**
 * Fetch the script's webfont, once, the first time somebody asks for it.
 *
 * Not in index.html: three Indic families are a few hundred kilobytes that
 * every staff screen in the clinic would pay for and almost none would use.
 * `display=swap` and the system fallbacks above mean the words are readable
 * before it arrives, and still readable if it never does.
 */
export function ensureLanguageFont(language: ArticleLanguage): void {
  const href = languageFontHref(language);
  if (!href || typeof document === "undefined") return;
  if (document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}
