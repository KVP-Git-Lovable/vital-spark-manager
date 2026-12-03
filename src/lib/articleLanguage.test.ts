import { describe, expect, it } from "vitest";
import {
  ARTICLE_LANGUAGES, TRANSLATED_LANGUAGES, articleInLanguage, isArticleLanguage,
  offeredLanguages, translationIsApproved, translationIsBehind, type ArticleTranslation,
} from "./articleLanguage";

/**
 * The one rule worth a test of its own: a translation no doctor has approved
 * must never reach a patient. The screen this feeds is the one the doctor
 * turns round, so "it is only a draft, nobody will show it" is not a defence.
 */

const kn = (over: Partial<ArticleTranslation> = {}): ArticleTranslation => ({
  language: "kn",
  title: "ಮುಖದ ಕೂದಲು ಕಡಿಮೆ ಮಾಡುವುದು",
  patient_summary: "ಲೇಸರ್ ಚಿಕಿತ್ಸೆ ಕೂದಲನ್ನು ತೆಳುವಾಗಿಸುತ್ತದೆ.",
  patient_facts: { sessions: "6" },
  status: "approved",
  ...over,
});

const article = {
  title: "Face hair reduction",
  patient_summary: "Laser treatment makes hair grow back finer.",
  patient_facts: { sessions: "6 to 8 sessions" },
};

describe("nothing unapproved reaches a patient", () => {
  it("does not offer a draft translation", () => {
    expect(offeredLanguages([kn({ status: "draft" })])).toEqual(["en"]);
  });

  it("does not offer an approved translation with no words in it", () => {
    // A row exists from the moment a draft is saved. An approval that landed
    // before the text would otherwise hand a patient an empty page.
    expect(offeredLanguages([kn({ patient_summary: "   " })])).toEqual(["en"]);
  });

  it("offers an approved one", () => {
    expect(offeredLanguages([kn()])).toEqual(["en", "kn"]);
  });

  it("falls back to English when the chosen language is only a draft", () => {
    const shown = articleInLanguage(article, [kn({ status: "draft" })], "kn");
    expect(shown.patient_summary).toBe(article.patient_summary);
    expect(shown.title).toBe("Face hair reduction");
  });

  it("falls back to English when there is no translation at all", () => {
    expect(articleInLanguage(article, [], "ml").patient_summary).toBe(article.patient_summary);
    expect(articleInLanguage(article, null, "hi").patient_summary).toBe(article.patient_summary);
  });
});

describe("reading it in the chosen language", () => {
  it("swaps the words, the facts and the title", () => {
    const shown = articleInLanguage(article, [kn()], "kn");
    expect(shown.patient_summary).toContain("ಲೇಸರ್");
    expect(shown.title).toContain("ಮುಖದ");
    expect(shown.patient_facts).toEqual({ sessions: "6" });
  });

  it("keeps the English title when the translation left it blank", () => {
    const shown = articleInLanguage(article, [kn({ title: "" })], "kn");
    expect(shown.title).toBe("Face hair reduction");
    expect(shown.patient_summary).toContain("ಲೇಸರ್");
  });

  it("returns the article untouched for English", () => {
    expect(articleInLanguage(article, [kn()], "en")).toBe(article);
  });

  it("keeps the languages in one fixed order, whatever order the rows arrive in", () => {
    const rows = [kn({ language: "hi" }), kn({ language: "ml" }), kn()];
    expect(offeredLanguages(rows)).toEqual(["en", "kn", "ml", "hi"]);
  });
});

describe("telling staff the English has moved on", () => {
  it("flags a translation made from an older revision", () => {
    expect(translationIsBehind(kn({ source_revision: 3 }), 5)).toBe(true);
  });

  it("does not flag one that is current", () => {
    expect(translationIsBehind(kn({ source_revision: 5 }), 5)).toBe(false);
  });

  it("says nothing when it cannot tell", () => {
    expect(translationIsBehind(kn({ source_revision: null }), 5)).toBe(false);
    expect(translationIsBehind(kn({ source_revision: 3 }), null)).toBe(false);
  });
});

describe("the language codes themselves", () => {
  it("accepts the four and nothing else", () => {
    for (const l of ARTICLE_LANGUAGES) expect(isArticleLanguage(l)).toBe(true);
    expect(isArticleLanguage("ta")).toBe(false);
    expect(isArticleLanguage("")).toBe(false);
    expect(isArticleLanguage(null)).toBe(false);
  });

  it("does not count English among the translations", () => {
    expect(TRANSLATED_LANGUAGES).toEqual(["kn", "ml", "hi"]);
  });

  it("approves only on both halves of the rule", () => {
    expect(translationIsApproved(kn())).toBe(true);
    expect(translationIsApproved(kn({ status: "draft" }))).toBe(false);
    expect(translationIsApproved(kn({ patient_summary: "" }))).toBe(false);
    expect(translationIsApproved(null)).toBe(false);
  });
});
