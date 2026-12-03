import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PATIENT_ARTICLE_NAVIGATION } from "./patientArticlePath";
import { patientVersionUrl } from "./knowledge";

/**
 * The new tab opened on the clinic app with a sidebar and a 404 instead of the
 * article, because the service worker answered the navigation out of the
 * precached index.html of an older build - one with no /knowledge/:id/patient
 * route in it. Naming the path in navigateFallbackDenylist is what stops that.
 *
 * Which makes this pattern load-bearing in a way nothing at runtime would
 * notice: get it subtly wrong and the worker simply goes on serving the stale
 * shell, with no error anywhere.
 */

/** How workbox matches a denylist entry: NavigationRoute.js:85-87. */
const asWorkboxTestsIt = (href: string) => {
  const url = new URL(href, "https://clinic.example");
  return url.pathname + url.search;
};

const ARTICLE = { id: "7c9f1e2a-0000-4a00-8000-000000000001", title: "Laser Toning Treatment" };

describe("the URL the worker is told not to answer from its cache", () => {
  it("is the URL the button actually opens", () => {
    // The assertion the whole fix rests on: these two are written in different
    // files, for different systems, and nothing else would catch them drifting.
    expect(PATIENT_ARTICLE_NAVIGATION.test(asWorkboxTestsIt(patientVersionUrl(ARTICLE)))).toBe(true);
  });

  it("still matches with a patient in the room", () => {
    const href = patientVersionUrl(ARTICLE, "p1");
    expect(href).toContain("patient=p1");
    expect(PATIENT_ARTICLE_NAVIGATION.test(asWorkboxTestsIt(href))).toBe(true);
  });

  it("matches the path and query together, which is what workbox hands it", () => {
    // A pattern anchored straight after "patient" passes a pathname-only test
    // and then never matches the real URL, which always carries ?service=.
    expect(PATIENT_ARTICLE_NAVIGATION.test("/knowledge/a1/patient?service=Laser%20Toning")).toBe(true);
  });

  it("matches the bare path too, for a link pasted without its query", () => {
    expect(PATIENT_ARTICLE_NAVIGATION.test("/knowledge/a1/patient")).toBe(true);
  });
});

describe("what it leaves alone", () => {
  it("does not take the staff article page off the shell", () => {
    // /knowledge/:id is an ordinary page inside the clinic layout; it has no
    // reason to skip the precache.
    expect(PATIENT_ARTICLE_NAVIGATION.test("/knowledge/a1")).toBe(false);
    expect(PATIENT_ARTICLE_NAVIGATION.test("/knowledge/a1?tab=patient")).toBe(false);
  });

  it("does not match the knowledge list, or a path that merely starts like it", () => {
    for (const other of ["/knowledge", "/knowledgebase/a1/patient", "/patient", "/patients/7"]) {
      expect(PATIENT_ARTICLE_NAVIGATION.test(other), other).toBe(false);
    }
  });

  it("is anchored at the start, so it cannot be reached from another path", () => {
    expect(PATIENT_ARTICLE_NAVIGATION.test("/x/knowledge/a1/patient")).toBe(false);
  });

  it("does not spill into a deeper path under it", () => {
    expect(PATIENT_ARTICLE_NAVIGATION.test("/knowledge/a1/patient/edit")).toBe(false);
  });

  it("allows exactly one id between knowledge and patient", () => {
    // [^/]+ and not .+ : a greedy segment would take any future
    // /knowledge/<anything>/<at>/<all>/patient route off the shell with it,
    // which is a decision for whoever adds that route, not a side effect.
    expect(PATIENT_ARTICLE_NAVIGATION.test("/knowledge/a1/drafts/patient")).toBe(false);
  });
});

describe("the service worker config", () => {
  /**
   * Source text, because the thing being asserted lives in generated code: the
   * pattern only does anything if vite.config.ts actually passes it to workbox.
   */
  const config = readFileSync("vite.config.ts", "utf8");

  it("hands the pattern to workbox as a navigation exception", () => {
    expect(config).toMatch(/navigateFallbackDenylist:\s*\[[^\]]*PATIENT_ARTICLE_NAVIGATION/);
  });

  it("keeps the OAuth exception that was already there", () => {
    expect(config).toMatch(/navigateFallbackDenylist:\s*\[\/\^\\\/~oauth\//);
  });

  it("keeps those paths working offline", () => {
    // They no longer get the precached shell for free, so the navigate rule
    // has to fall back to it by hand.
    expect(config).toContain('precacheFallback: { fallbackURL: "index.html" }');
  });
});
