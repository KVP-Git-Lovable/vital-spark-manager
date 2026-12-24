import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { handoutLabels, TRANSLATED_LANGUAGES } from "@/lib/articleLanguage";
import { FACT_CARDS } from "@/lib/patientSummary";

/**
 * The fact line under each translation shows TRANSLATED labels.
 *
 * The values arrive translated with the article; the labels ("Downtime",
 * "How it feels") are the app's own words and have to be looked up. The
 * handout and the patient viewer always did this. The review editor did not,
 * so a Hindi translation read "Downtime: आराम का समय लगता है" - half English,
 * on the one screen whose job is to show a reviewer what the patient will see.
 *
 * The first test is a source guard: the editor is a large component whose
 * render needs Supabase and a loaded script font, and what regresses here is
 * somebody dropping the lookup, which the source shows directly.
 */
describe("the translation review editor labels its fact line", () => {
  it("maps fact labels through the target language, not English", () => {
    const src = readFileSync("src/components/knowledge/ArticleTranslations.tsx", "utf8");
    expect(src).toMatch(/const t = language \? handoutLabels\(language\) : null;/);
    expect(src).toMatch(/label: t\?\.facts\[c\.key\] \?\? c\.label/);
  });

  it("every translated language actually has a word for every fact label", () => {
    for (const lang of TRANSLATED_LANGUAGES) {
      const labels = handoutLabels(lang);
      for (const [key] of FACT_CARDS) {
        const word = labels.facts[key];
        expect(word, `${lang}.facts.${key}`).toBeTruthy();
        // A label left as its English self would defeat the lookup silently.
        expect(word, `${lang}.facts.${key} is still English`)
          .not.toBe(handoutLabels("en").facts[key]);
      }
    }
  });

  it("Hindi and Kannada name the two labels the clinic reported", () => {
    expect(handoutLabels("hi").facts.downtime).toBe("आराम का समय");
    expect(handoutLabels("hi").facts.comfort).toBe("कैसा लगता है");
    expect(handoutLabels("kn").facts.downtime).toBe("ವಿಶ್ರಾಂತಿ ಅವಧಿ");
    expect(handoutLabels("kn").facts.comfort).toBe("ಹೇಗೆ ಅನಿಸುತ್ತದೆ");
  });
});
