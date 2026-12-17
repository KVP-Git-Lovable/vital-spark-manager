import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PatientArticleViewer, PatientArticleBody } from "./PatientArticleViewer";
import { PATIENT_SUMMARY_DISCLAIMER } from "@/lib/patientSummary";

/**
 * The screen a patient actually looks at.
 *
 * Before this existed, the patient summary was rendered inside the
 * prescription dialog with the doctors' own likes, dislikes and comments about
 * the article immediately below it. The assertions that matter most here are
 * therefore the negative ones: what is NOT on the page when the monitor is
 * turned round.
 */

const library = vi.fn();
const clinic = vi.fn((): { name: string; logo_url: string | null } =>
  ({ name: "The Skin Clinic", logo_url: null }));
/** The videos the scheduled search found for this article's service. */
const found = vi.fn((): unknown[] => []);
/** Rows of knowledge_article_translations, answered per article. */
const translations = vi.fn((_articleId?: string): unknown[] => []);
/** The article_id the translations query last filtered on. */
let translationsFor: string | undefined;

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: "https://signed.test/pic.png" }, error: null }) }) },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "is", "order", "limit"]) chain[m] = () => chain;
      // Recorded so the translations mock can answer per article: browsing to
      // another article must not be served the first one's Hindi.
      chain.eq = (column: string, value: string) => {
        if (column === "article_id") translationsFor = value;
        return chain;
      };
      chain.maybeSingle = async () => ({ data: clinic(), error: null });
      (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
        resolve({
          data: table === "clinic_settings" ? clinic()
            : table === "service_videos" ? found()
            : table === "knowledge_article_translations" ? translations(translationsFor)
            : library(),
          error: null,
        });
      return chain;
    },
  },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

/** The handout itself is built and tested in src/lib/patientHandout.test.ts;
 *  here all that matters is which language this screen asks it for. */
const printHandout = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/patientHandout", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/patientHandout")>()),
  printPatientHandout: (...args: unknown[]) => printHandout(...args),
}));
vi.mock("@/lib/newTab", () => ({ reserveTab: () => ({ close: vi.fn() }) }));

const ARTICLE = {
  id: "a1",
  title: "FACE HAIR REDUCTION",
  summary: "Laser hair reduction overview.",
  status: "published",
  is_active: true,
  patient_summary: "Facial laser treatment can reduce hair over several sessions.\n\nResults are not guaranteed.",
  patient_facts: {
    sessions: "6–8 sessions",
    comfort: "You may feel discomfort.",
    dos: ["Use sunscreen every day."],
    donts: ["Do not wax between sessions."],
    timeline: [{ when: "Before treatment", what: "Your doctor assesses your skin." }],
  },
  resources: [
    { id: "r1", kind: "image", title: "diagram.png", path: "x/y/z.png", note: "How the laser works." },
    { id: "r2", kind: "video", title: "How it works", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    { id: "r3", kind: "video", title: "AAD page on hair removal", url: "https://www.aad.org/public/cosmetic/hair-removal" },
  ],
};

/**
 * Images belonging to the ARTICLE, not to the chrome around it.
 *
 * The header carries the clinic's logo now, and it is the first <img> in the
 * document - so "the first image on the page" stopped meaning "the article's
 * picture" the moment that landed.
 */
const articleImages = () =>
  [...(document.querySelector("article")?.querySelectorAll("img") ?? [])];
const articleImage = () => articleImages()[0] ?? null;

/** Radix activates a tab on mousedown, not click: fireEvent.click leaves the
 *  panel exactly as it was, which is a cheerful way to write a test that
 *  checks nothing. */
const openTab = (name: string) =>
  fireEvent.mouseDown(screen.getByRole("tab", { name }));

const render_ = (props: Partial<React.ComponentProps<typeof PatientArticleViewer>> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PatientArticleViewer article={ARTICLE as never} open onOpenChange={() => {}} {...props} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  library.mockReturnValue([ARTICLE]);
  found.mockReturnValue([]);
  translations.mockReturnValue([]);
  translationsFor = undefined;
  printHandout.mockClear();
  // framer-motion's whileInView wants one and jsdom has none, so without this
  // every render in this file throws before a single assertion runs. That was
  // already true before the language picker landed.
  globalThis.IntersectionObserver ||= class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
    root = null;
    rootMargin = "";
    thresholds = [];
  } as never;
  // Radix Select needs these and jsdom has neither.
  Element.prototype.hasPointerCapture ||= (() => false) as never;
  Element.prototype.setPointerCapture ||= (() => {}) as never;
  Element.prototype.releasePointerCapture ||= (() => {}) as never;
  Element.prototype.scrollIntoView ||= (() => {}) as never;
});

describe("what the patient sees", () => {
  it("shows the title, the overview and the glance cards", () => {
    render_();
    // Once as the hero heading a patient reads, once as the dialog's
    // accessible name for a screen reader - not twice on screen.
    expect(screen.getByRole("heading", { level: 1, name: "FACE HAIR REDUCTION" })).toBeTruthy();
    expect(screen.getByText(/Facial laser treatment can reduce hair/)).toBeTruthy();
    // Paragraphs are split on blank lines, not run together.
    expect(screen.getByText("Results are not guaranteed.")).toBeTruthy();
    expect(screen.getByText("6–8 sessions")).toBeTruthy();
    expect(screen.getByText("You may feel discomfort.")).toBeTruthy();
  });

  it("shows the do, the don't and the timeline", () => {
    render_();
    expect(screen.getByText("Please do")).toBeTruthy();
    expect(screen.getByText("Use sunscreen every day.")).toBeTruthy();
    expect(screen.getByText("Please don't")).toBeTruthy();
    expect(screen.getByText("Do not wax between sessions.")).toBeTruthy();
    expect(screen.getByText("What happens, and when")).toBeTruthy();
    expect(screen.getByText("Your doctor assesses your skin.")).toBeTruthy();
  });

  it("plays a YouTube resource instead of linking away to it", async () => {
    render_();
    const frame = await waitFor(() => {
      const f = document.body.querySelector("iframe");
      if (!f) throw new Error("no iframe");
      return f;
    });
    expect(frame.getAttribute("src")).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });

  it("keeps an ordinary web page as a link under Read more", () => {
    // Every "video" resource in the clinic's data today is a web page, not a
    // video. Those must not become an empty frame.
    render_();
    expect(screen.getByText("Read more")).toBeTruthy();
    const link = screen.getByText("AAD page on hair removal").closest("a");
    expect(link?.getAttribute("href")).toBe("https://www.aad.org/public/cosmetic/hair-removal");
    expect(link?.getAttribute("rel")).toContain("noopener");
  });

  it("shows the article's picture with its caption, not its filename", async () => {
    render_();
    await waitFor(() => expect(articleImage()).toBeTruthy());
    const img = articleImage()!;
    expect(img.getAttribute("src")).toBe("https://signed.test/pic.png");
    // The alt is the clinician's note; "diagram.png" is a filename and says
    // nothing to a patient.
    expect(img.getAttribute("alt")).toBe("How the laser works.");
    expect(document.body.textContent).not.toContain("diagram.png");
  });

  it("shows a pasted picture link as a picture, not as further reading", async () => {
    // The editor offers "Picture link" as well as an upload, so an image can
    // arrive with a url and no path. It used to fall through to Read more.
    render_({
      article: {
        ...ARTICLE,
        resources: [{ id: "r9", kind: "image", title: "chart", url: "https://pics.test/chart.png", note: "A chart." }],
      } as never,
    });
    await waitFor(() => expect(articleImage()).toBeTruthy());
    expect(articleImage()!.getAttribute("src")).toBe("https://pics.test/chart.png");
    expect(screen.queryByText("Read more")).toBeNull();
  });

  it("skips a picture with nothing to show rather than spinning for ever", () => {
    // The editor cannot make one, but the resources column is jsonb and has
    // been written by an import and by the AI. Without the guard this shows
    // "Loading picture…" permanently, mid-consultation.
    render_({
      article: { ...ARTICLE, resources: [{ id: "r8", kind: "image", title: "ghost" }] } as never,
    });
    expect(articleImage()).toBeNull();
    expect(document.body.textContent).not.toContain("Loading picture");
  });

  it("leads with the cover picture, which is what stops it being a wall of text", async () => {
    render_({ article: { ...ARTICLE, cover_image_path: "covers/face.png" } as never });
    await waitFor(() => expect(articleImage()).toBeTruthy());
    const hero = articleImage()!;
    expect(hero.getAttribute("src")).toBe("https://signed.test/pic.png");
    // Decorative: the title sits over it as real text, so a screen reader
    // must not hear the picture announced as well.
    expect(hero.getAttribute("alt")).toBe("");
  });

  it("still draws the band when an article has no cover", () => {
    render_({ article: { ...ARTICLE, cover_image_path: null, resources: [] } as never });
    // The heading has somewhere to sit either way; it never collapses to
    // plain text on a white page.
    expect(screen.getByRole("heading", { level: 1, name: "FACE HAIR REDUCTION" })).toBeTruthy();
  });

  it("sets the first paragraph apart from the rest", () => {
    render_();
    const lead = screen.getByText(/Facial laser treatment can reduce hair/);
    const body = screen.getByText("Results are not guaranteed.");
    expect(lead.className).not.toBe(body.className);
    expect(lead.className).toMatch(/text-lg|text-xl/);
  });

  it("heads the video so a patient knows there is something to watch", async () => {
    render_();
    expect(await screen.findByRole("heading", { name: /watch/i })).toBeTruthy();
  });

  it("numbers the timeline steps", () => {
    render_({
      article: {
        ...ARTICLE,
        patient_facts: {
          timeline: [
            { when: "Before", what: "One." },
            { when: "On the day", what: "Two." },
            { when: "After", what: "Three." },
          ],
        },
      } as never,
    });
    // A sequence has to read as a sequence; the numbers are what do that.
    for (const n of ["1", "2", "3"]) expect(screen.getByText(n)).toBeTruthy();
  });

  it("fills the screen, and splits into two columns rather than one long line", () => {
    render_();
    const article = screen.getByRole("heading", { level: 1 }).closest("article");
    expect(article).toBeTruthy();
    // No narrow sheet: the page is the width of the screen.
    expect(article!.className).not.toMatch(/max-w-3xl/);
    expect(article!.className).toMatch(/w-full/);

    // The grid that makes a wide screen a spread. Without the second column
    // the text would run the whole width, which is the thing a brochure
    // never does.
    const grid = screen.getByText("At a glance").closest("section")!
      .closest("div[class*='grid-cols']")!;
    expect(grid, "the quick facts must sit inside the page grid").toBeTruthy();
    expect(grid.className).toMatch(/lg:grid-cols-\[minmax\(0,1fr\)_340px\]/);
    // Wide, but not unbounded - a line of text across a 2560px monitor is
    // unreadable however full-screen the page is.
    expect(grid.className).toMatch(/max-w-\[1500px\]/);
  });

  it("puts the quick facts beside the words on a wide screen", () => {
    render_();
    // The grid placement rides on the reveal wrapper, so it has to survive
    // both the animated and the reduced-motion path.
    const glance = screen.getByText("At a glance").closest("section")!.parentElement!;
    expect(glance.className).toMatch(/lg:col-start-2/);
    expect(glance.className).toMatch(/lg:row-start-1/);
  });

  it("carries the disclaimer", () => {
    render_();
    // The shared constant, so the viewer and the printed handout say the
    // same thing rather than two near-identical sentences.
    expect(screen.getByText(PATIENT_SUMMARY_DISCLAIMER)).toBeTruthy();
  });
});

describe("what the patient must never see", () => {
  it("renders no clinical text, however the article is loaded", () => {
    // The viewer is given the whole article row elsewhere in the app, so the
    // protection has to be that these fields are never read - not that the
    // caller remembered to strip them.
    render_({
      article: {
        ...ARTICLE,
        clinical_protocol: "Use the 1064nm handpiece at 14 J/cm2.",
        contraindications: "Avoid in active infection.",
        pre_post_care: "Ice for ten minutes.",
      } as never,
    });
    expect(document.body.textContent).not.toContain("1064nm");
    expect(document.body.textContent).not.toContain("Avoid in active infection");
    expect(document.body.textContent).not.toContain("Ice for ten minutes");
  });

  it("renders no doctor feedback, votes or open counts", () => {
    render_();
    const text = document.body.textContent ?? "";
    for (const leak of ["opens", "Doctor feedback", "Post comment", "Previous comments"]) {
      expect(text).not.toContain(leak);
    }
  });
});

describe("when there is no patient version", () => {
  it("says so and offers to write one", () => {
    const onWrite = vi.fn();
    render_({
      article: { ...ARTICLE, patient_summary: "", patient_facts: {} } as never,
      onWritePatientVersion: onWrite,
    });
    expect(screen.getByText("No patient version yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /write the patient version/i }));
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it("refuses an unpublished article even when the words are written", () => {
    // patientSummaryIsPublic is the gate everywhere else; the viewer asks it
    // again rather than trusting whoever opened it.
    render_({ article: { ...ARTICLE, status: "draft" } as never });
    expect(screen.getByText("No patient version yet")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Facial laser treatment can reduce hair");
  });

  it("offers no handout for something a patient may not be shown", () => {
    render_({ article: { ...ARTICLE, is_active: false } as never });
    expect(screen.queryByRole("button", { name: /print handout/i })).toBeNull();
  });
});

describe("see other articles", () => {
  it("lists only articles a patient may be shown", async () => {
    library.mockReturnValue([
      ARTICLE,
      { ...ARTICLE, id: "a2", title: "SKIN BOOSTER" },
      { ...ARTICLE, id: "a3", title: "NOT WRITTEN YET", patient_summary: "", patient_facts: {} },
    ]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    await screen.findByText("SKIN BOOSTER");
    expect(screen.queryByText("NOT WRITTEN YET")).toBeNull();
  });

  it("switches the viewer to the article picked, without leaving", async () => {
    library.mockReturnValue([ARTICLE, { ...ARTICLE, id: "a2", title: "SKIN BOOSTER" }]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));
    fireEvent.click(await screen.findByText("SKIN BOOSTER"));

    await waitFor(() => expect(screen.getAllByText("SKIN BOOSTER").length).toBeGreaterThan(0));
    expect(screen.getByText(/Facial laser treatment can reduce hair/)).toBeTruthy();
  });

  it("groups by who the article was written for, suited ones first", async () => {
    // It used to caption each tile, and the only other thing it could say was
    // "Written for other patients" - which the patient is sitting in front of
    // the monitor reading. A heading over a group tells the doctor the same
    // thing without putting a verdict on the patient's own tile.
    library.mockReturnValue([
      { ...ARTICLE, id: "a2", title: "SKIN BOOSTER", gender: "both", age_rule: "all_ages", min_age: null, max_age: null },
      { ...ARTICLE, id: "a3", title: "FOR CHILDREN", gender: "both", age_rule: "range", min_age: 0, max_age: 12 },
    ]);
    render_({ age: 30, gender: "male" });
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    await screen.findByText("SKIN BOOSTER");
    // Scoped to the library: the dialog's own accessible name is an sr-only
    // h2 that would otherwise come back first.
    const shelf = within(screen.getByTestId("patient-library"));
    const headings = shelf.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Suited to this patient", "Other treatments"]);
    // The old caption is gone, not merely moved.
    expect(screen.queryByText(/written for other patients/i)).toBeNull();

    // And under the right one: the children's article is not offered to a
    // thirty-year-old as a suitable choice. Asserted by containment, not by
    // order, so a reshuffle cannot pass by accident.
    const otherShelf = shelf.getByText("Other treatments").closest("section")!;
    expect(within(otherShelf).getByText("FOR CHILDREN")).toBeTruthy();
    expect(within(otherShelf).queryByText("SKIN BOOSTER")).toBeNull();
  });

  it("uses no headings at all when there is nothing to split", async () => {
    // The article page passes no age and no gender, so every article lands in
    // one group. A section heading over the only section is noise.
    library.mockReturnValue([
      ARTICLE,
      { ...ARTICLE, id: "a2", title: "SKIN BOOSTER" },
    ]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    await screen.findByText("SKIN BOOSTER");
    expect(within(screen.getByTestId("patient-library")).queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("shows each treatment's cover picture, which is why the shelf exists", async () => {
    // The query had never asked for cover_image_path, so every tile drew a
    // blank. Nothing else in the component would fail without it.
    library.mockReturnValue([{ ...ARTICLE, id: "a2", title: "SKIN BOOSTER", cover_image_path: "covers/boost.png" }]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    const tile = (await screen.findByText("SKIN BOOSTER")).closest("button")!;
    await waitFor(() => expect(tile.querySelector("img")?.getAttribute("src")).toBe("https://signed.test/pic.png"));
  });

  it("draws a tinted band rather than a blank box when there is no cover", async () => {
    library.mockReturnValue([{ ...ARTICLE, id: "a2", title: "SKIN BOOSTER", cover_image_path: null }]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    const tile = (await screen.findByText("SKIN BOOSTER")).closest("button")!;
    expect(tile.querySelector("img")).toBeNull();
    expect(tile.innerHTML).toMatch(/bg-gradient-to-br/);
  });

  it("marks the article already on screen instead of greying it out", async () => {
    // It used to be disabled at opacity-50, which read as broken rather than
    // as the one you are looking at.
    library.mockReturnValue([ARTICLE, { ...ARTICLE, id: "a2", title: "SKIN BOOSTER" }]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    await screen.findByText("SKIN BOOSTER");
    // Reached through the chip: the dialog's own accessible name is an
    // sr-only copy of this same title.
    const tile = screen.getByText("Showing now").closest("button")!;
    expect(tile.hasAttribute("disabled")).toBe(true);
    expect(tile.getAttribute("aria-current")).toBe("true");
    expect(tile.className).not.toMatch(/opacity-50/);
  });

  it("asks the database for the cover, which is the whole reason it was blank", async () => {
    // The mock's select() discards its argument, so no behavioural test can
    // see this: drop the column and every tile silently falls back to a tint
    // with nothing failing. The source is the only place it is visible.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/knowledge/PatientArticleViewer.tsx", "utf8");
    const select = src.split("\n").find((l) => l.includes(".select(") && l.includes("patient_summary"))!;
    expect(select).toContain("cover_image_path");
  });

  it("names each tile by its treatment, not just displays the words", async () => {
    // A title tucked under an aria-hidden overlay still satisfies getByText
    // while leaving the tile nameless to a screen reader - a regression no
    // other assertion here would notice.
    library.mockReturnValue([{ ...ARTICLE, id: "a2", title: "SKIN BOOSTER" }]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    expect(await screen.findByRole("button", { name: /SKIN BOOSTER/ })).toBeTruthy();
  });

  it("never uses a picture from inside an article as its cover", async () => {
    // coverPath deliberately does not fall back to the article's attachments:
    // those are clinical figures - skin cross-sections, anatomical drawings -
    // and one of them as a brochure cover is what the clinic asked to stop.
    // The row below has no cover and one such attachment.
    library.mockReturnValue([{
      ...ARTICLE, id: "a2", title: "SKIN BOOSTER", cover_image_path: null,
      resources: [{ id: "r1", kind: "image", title: "cross-section.png", path: "x/y/z.png" }],
    }]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    const tile = (await screen.findByText("SKIN BOOSTER")).closest("button")!;
    expect(tile.querySelector("img")).toBeNull();
  });

  it("fills the screen, like the rest of the patient view", () => {
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    const shelf = screen.getByTestId("patient-library");
    expect(shelf.className).not.toMatch(/max-w-3xl/);
    expect(shelf.className).toMatch(/max-w-\[1500px\]/);
    expect(shelf.innerHTML).toMatch(/sm:grid-cols-2/);
    expect(shelf.innerHTML).toMatch(/lg:grid-cols-3/);
  });

  it("drops a shelf heading when the search empties that shelf", async () => {
    // The groups must come from what the search left, not from everything
    // loaded, or a heading is left standing over nothing.
    library.mockReturnValue([
      { ...ARTICLE, id: "a2", title: "SKIN BOOSTER", gender: "both", age_rule: "all_ages", min_age: null, max_age: null },
      { ...ARTICLE, id: "a3", title: "FOR CHILDREN", gender: "both", age_rule: "range", min_age: 0, max_age: 12 },
    ]);
    render_({ age: 30, gender: "male" });
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));
    await screen.findByText("SKIN BOOSTER");

    fireEvent.change(screen.getByLabelText("Search treatments"), { target: { value: "BOOSTER" } });
    expect(screen.queryByText("FOR CHILDREN")).toBeNull();
    expect(screen.queryByText("Other treatments")).toBeNull();
    expect(screen.queryByText("Suited to this patient")).toBeNull();
  });

  it("puts nothing on a tile that a patient must not read", async () => {
    // The real query returns whole article rows. The tile must read the
    // title, the summary and the cover, and nothing else - the same rule the
    // article body is held to.
    library.mockReturnValue([{
      ...ARTICLE, id: "a2", title: "SKIN BOOSTER",
      status: "published", is_critical: true, ai_generated: true,
      clinical_protocol: "Use the 1064nm handpiece at 14 J/cm2.",
      contraindications: "Avoid in active infection.",
      gender: "female", age_rule: "range", min_age: 18, max_age: 40,
    }]);
    render_();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    await screen.findByText("SKIN BOOSTER");
    const text = document.body.textContent ?? "";
    for (const leak of ["1064nm", "Avoid in active infection", "Critical", "AI-assisted", "18–40", "female"]) {
      expect(text).not.toContain(leak);
    }
  });
});

describe("the same body, embedded in the article page", () => {
  /**
   * The article page's "For the patient" tab used to render a different,
   * older component. A clinician checking their wording therefore saw a
   * layout no patient would ever be shown, and the two were free to drift
   * apart with nothing to catch it. These hold them together.
   */
  const renderBody = (level?: 1 | 2) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PatientArticleBody article={ARTICLE as never} headingLevel={level} />
      </QueryClientProvider>,
    );

  it("is the very thing the tab renders - not a second rendering of its own", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/pages/KnowledgeArticleDetail.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    expect(page).toContain("<PatientArticleBody article={article}");
    // The older component rendered the patient version a different way. It
    // still has a job - previewing an unsaved AI draft inside the editor -
    // but it is no longer what this page shows.
    expect(page).not.toContain("<PatientSummary ");
  });

  it("carries the whole brochure, not just the words", () => {
    renderBody(2);
    expect(screen.getByText("FACE HAIR REDUCTION")).toBeTruthy();
    expect(screen.getByText("At a glance")).toBeTruthy();
    expect(screen.getByText("6–8 sessions")).toBeTruthy();
    expect(screen.getByText("What happens, and when")).toBeTruthy();
    expect(screen.getByText("Use sunscreen every day.")).toBeTruthy();
    expect(screen.getByText(PATIENT_SUMMARY_DISCLAIMER)).toBeTruthy();
  });

  it("drops its title to an h2, because the page already has the h1", () => {
    renderBody(2);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "FACE HAIR REDUCTION" })).toBeTruthy();
  });

  it("is still an h1 when nothing else on the screen is the heading", () => {
    renderBody();
    expect(screen.getByRole("heading", { level: 1, name: "FACE HAIR REDUCTION" })).toBeTruthy();
  });

  it("leaks no clinical text here either, and the page hands it the whole row", () => {
    // The page holds the full article - the clinical tab is right beside this
    // one - so the embedded body is handed every field, exactly as the dialog
    // is. The protection is that it never reads them.
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PatientArticleBody
          headingLevel={2}
          article={{
            ...ARTICLE,
            clinical_protocol: "Use the 1064nm handpiece at 14 J/cm2.",
            contraindications: "Avoid in active infection.",
            pre_post_care: "Ice for ten minutes.",
          } as never}
        />
      </QueryClientProvider>,
    );
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("1064nm");
    expect(text).not.toContain("Avoid in active infection");
    expect(text).not.toContain("Ice for ten minutes");
  });
});

describe("filtering the article by section", () => {
  const YOUTUBE = { id: "v9", kind: "video", title: "How it works", url: "https://youtu.be/dQw4w9WgXcQ" };

  it("offers no tabs at all when there is nothing to filter", async () => {
    // An article with no pictures and no videos keeps the layout it had.
    render_({ article: { ...ARTICLE, resources: [] } as never });
    await screen.findByText(/Facial laser treatment/);
    expect(screen.queryByRole("tab", { name: "All" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Photos" })).toBeNull();
  });

  it("offers no Videos tab when the only 'video' is a web page", async () => {
    // Every video the clinic has today is an AAD page. A Videos tab here
    // would open on nothing, so the fixture is stripped to that case.
    render_({
      article: {
        ...ARTICLE,
        resources: ARTICLE.resources.filter((r) => !String(r.url ?? "").includes("youtube")),
      } as never,
    });
    await screen.findByRole("tab", { name: "Photos" });
    expect(screen.queryByRole("tab", { name: "Videos" })).toBeNull();
  });

  it("offers no Photos tab when an article has only a video", async () => {
    // The mirror of the Videos case, and the one I forgot: a bar can offer
    // Photos while there is not a picture in the article.
    render_({
      article: {
        ...ARTICLE,
        resources: [{ id: "v9", kind: "video", title: "How it works", url: "https://youtu.be/dQw4w9WgXcQ" }],
      } as never,
    });
    await screen.findByRole("tab", { name: "Videos" });
    expect(screen.queryByRole("tab", { name: "Photos" })).toBeNull();
  });

  it("offers a Videos tab once an article really has one", async () => {
    render_({ article: { ...ARTICLE, resources: [...ARTICLE.resources, YOUTUBE] } as never });
    expect(await screen.findByRole("tab", { name: "Videos" })).toBeTruthy();
  });

  it("shows everything on All, which is where it opens", async () => {
    render_();
    await screen.findByText(/Facial laser treatment/);
    expect(screen.getByRole("tab", { name: "All" }).getAttribute("data-state")).toBe("active");
    expect(screen.getByText("At a glance")).toBeTruthy();
    // The fixture has no cover, so the hero is a tint: the only image on
    // All is the article's own picture.
    await waitFor(() => expect(articleImages()).toHaveLength(1));
  });

  it("Overview keeps the words, the facts and the aftercare, and drops the pictures", async () => {
    render_();
    await screen.findByRole("tab", { name: "Overview" });
    openTab("Overview");

    expect(screen.getByText(/Facial laser treatment/)).toBeTruthy();
    expect(screen.getByText("At a glance")).toBeTruthy();
    expect(screen.getByText("Use sunscreen every day.")).toBeTruthy();
    expect(screen.getByText("What happens, and when")).toBeTruthy();
    // The article's own picture is filtered out.
    await waitFor(() => expect(articleImages()).toHaveLength(0));
  });

  it("Photos shows the pictures and not the words", async () => {
    render_();
    await screen.findByRole("tab", { name: "Photos" });
    openTab("Photos");

    await waitFor(() => expect(articleImages()).toHaveLength(1));
    expect(screen.queryByText(/Facial laser treatment/)).toBeNull();
    expect(screen.queryByText("At a glance")).toBeNull();
    expect(screen.queryByText("What happens, and when")).toBeNull();
  });

  it("Videos shows the player and not the pictures", async () => {
    render_({ article: { ...ARTICLE, resources: [...ARTICLE.resources, YOUTUBE] } as never });
    await screen.findByRole("tab", { name: "Videos" });
    openTab("Videos");

    expect(screen.getByRole("heading", { name: /watch/i })).toBeTruthy();
    expect(screen.queryByText(/Facial laser treatment/)).toBeNull();
    // The article's picture belongs to the Photos tab.
    await waitFor(() => expect(articleImages()).toHaveLength(0));
  });

  it("keeps further reading with the words, because a page is neither", async () => {
    // The clinic's AAD "videos" land here. They are not photos and they do
    // not play, so Overview is where they belong.
    render_();
    fireEvent.click(await screen.findByRole("tab", { name: "Overview" }));
    expect(screen.getByText("Read more")).toBeTruthy();

    openTab("Photos");
    expect(screen.queryByText("Read more")).toBeNull();
  });
});

describe("the clinic's own mark", () => {
  it("shows the logo uploaded in Settings", async () => {
    clinic.mockReturnValue({ name: "The Skin Clinic", logo_url: "https://cdn.test/uploaded.png" });
    render_();
    await waitFor(() =>
      expect(screen.getByAltText("").getAttribute("src")).toBe("https://cdn.test/uploaded.png"));
  });

  it("falls back to the bundled mark, so a patient never sees a broken image", async () => {
    clinic.mockReturnValue({ name: "The Skin Clinic", logo_url: null });
    render_();
    await waitFor(() =>
      expect(screen.getByAltText("").getAttribute("src")).toMatch(/skin-clinic-logo/));
  });

  it("names the clinic from its settings", async () => {
    clinic.mockReturnValue({ name: "The Skin Clinic Mangalore", logo_url: null });
    render_();
    expect(await screen.findByText("The Skin Clinic Mangalore")).toBeTruthy();
  });
});

/**
 * The videos a scheduled search found for this service.
 *
 * Nobody approves these before a patient sees them, which is what the clinic
 * asked for. So what matters here is that they are told apart from the videos
 * a doctor chose, and that they cannot conjure a tab out of nothing.
 */
describe("videos found for the service", () => {
  const WITH_SERVICE = { ...ARTICLE, service_id: "svc-1" };
  const FOUND = [
    { id: "f1", video_id: "aaaaaaaaaaa", title: "What to expect", channel: "Mayo Clinic", rank: 0, hidden_at: null },
    { id: "f2", video_id: "bbbbbbbbbbb", title: "Aftercare", channel: "AAD", rank: 1, hidden_at: null },
  ];

  const players = () =>
    [...(document.querySelector("article")?.querySelectorAll("iframe") ?? [])];

  it("offers a Videos tab for an article with no video of its own", async () => {
    // The article here has only a picture and an AAD web page - nothing that
    // plays. Before the search ran, this article had no Videos tab at all.
    found.mockReturnValue(FOUND);
    render_({
      article: {
        ...WITH_SERVICE,
        resources: [{ id: "r1", kind: "image", title: "d.png", path: "x/y/z.png" }],
      } as never,
    });
    await screen.findByRole("tab", { name: "Videos" });
  });

  it("plays what the search found", async () => {
    found.mockReturnValue(FOUND);
    render_({ article: WITH_SERVICE as never });
    await waitFor(() =>
      expect(players().some((f) => f.getAttribute("src")?.includes("aaaaaaaaaaa"))).toBe(true));
  });

  it("puts the clinic's own video above the found ones", async () => {
    // A doctor chose the first one on purpose. It should not be buried under
    // whatever a search turned up.
    found.mockReturnValue(FOUND);
    render_({ article: WITH_SERVICE as never });
    await waitFor(() => expect(players().length).toBeGreaterThan(2));
    const srcs = players().map((f) => f.getAttribute("src") ?? "");
    expect(srcs[0]).toContain("dQw4w9WgXcQ");
    expect(srcs[1]).toContain("aaaaaaaaaaa");
  });

  it("says which videos came off YouTube by itself", async () => {
    found.mockReturnValue(FOUND);
    render_({ article: WITH_SERVICE as never });
    await screen.findByText("More from YouTube");
  });

  it("names the channel under a found video, so a doctor can see its source", async () => {
    found.mockReturnValue(FOUND);
    render_({ article: WITH_SERVICE as never });
    await screen.findByText("What to expect · Mayo Clinic");
  });

  it("does not head them when the clinic added none of its own", async () => {
    // With nothing to contrast against, the heading labels the only thing on
    // the page and says nothing.
    found.mockReturnValue(FOUND);
    render_({
      article: {
        ...WITH_SERVICE,
        resources: [{ id: "r1", kind: "image", title: "d.png", path: "x/y/z.png" }],
      } as never,
    });
    await screen.findByRole("tab", { name: "Videos" });
    expect(screen.queryByText("More from YouTube")).toBeNull();
  });

  it("offers no Videos tab when the search found nothing", async () => {
    found.mockReturnValue([]);
    render_({
      article: {
        ...WITH_SERVICE,
        resources: [{ id: "r1", kind: "image", title: "d.png", path: "x/y/z.png" }],
      } as never,
    });
    await screen.findByRole("tab", { name: "Photos" });
    expect(screen.queryByRole("tab", { name: "Videos" })).toBeNull();
  });

  it("never plays one a doctor removed", async () => {
    // The row is kept in the table so a later search cannot restore it, which
    // is exactly why it has to be filtered on the way out.
    found.mockReturnValue([{ ...FOUND[0], hidden_at: "2026-12-01T00:00:00Z" }]);
    render_({
      article: {
        ...WITH_SERVICE,
        resources: [{ id: "r1", kind: "image", title: "d.png", path: "x/y/z.png" }],
      } as never,
    });
    await screen.findByRole("tab", { name: "Photos" });
    expect(screen.queryByRole("tab", { name: "Videos" })).toBeNull();
  });

  it("asks for nothing when the article has no service", async () => {
    // Every article has one in the database, but the viewer's type makes it
    // optional - and a query with an undefined key would fetch every row.
    render_({ article: ARTICLE as never });
    await screen.findByRole("tab", { name: "Photos" });
    expect(found).not.toHaveBeenCalled();
  });
});

/**
 * The clinic translated an article into Hindi, approved it, and then found
 * "Print handout" still produced an English sheet with nowhere to change it.
 * The picker existed only on the patient page reached from an appointment;
 * this screen, opened from the Knowledge article, never had one and always
 * asked the handout for English.
 */
const HINDI = {
  id: "t1",
  language: "hi",
  status: "approved",
  title: "चेहरे के बाल कम करना",
  patient_summary: "चेहरे पर लेज़र उपचार से आपके बाल पतले हो सकते हैं।",
  patient_facts: { sessions: "6–8 सत्र", comfort: "आपको तकलीफ़ महसूस हो सकती है।" },
  source_revision: 4,
  approved_at: "2026-12-17T12:28:08.99Z",
};

const languagePicker = () => screen.queryByTestId("article-language");

/**
 * Wait until the translations have arrived AND been rendered.
 *
 * Without this, "the picker is absent" is asserted on the first render, before
 * the query resolves - so it passes however the languages are filtered. That
 * was true of the three tests below until a deliberate mutation ignoring
 * approval status sailed straight through all of them.
 */
const afterTranslationsLoad = async () => {
  await screen.findByRole("button", { name: /Print handout/ });
  await waitFor(() => expect(translations).toHaveBeenCalled());
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};

const chooseHindi = async () => {
  fireEvent.click(await screen.findByTestId("article-language"));
  fireEvent.click(await screen.findByRole("option", { name: "हिन्दी" }));
};

/** What this screen asked the handout builder for, on the last print. */
const lastHandoutCall = () =>
  printHandout.mock.calls[printHandout.mock.calls.length - 1] as unknown[];

describe("reading the article in another language", () => {
  it("offers no picker when English is all there is", async () => {
    render_();
    await afterTranslationsLoad();
    expect(languagePicker()).toBeNull();
  });

  it("offers no picker for a translation still in draft", async () => {
    // An unreviewed translation of clinical instructions must never reach a
    // patient, and the dropdown is where it would.
    translations.mockReturnValue([{ ...HINDI, status: "draft" }]);
    render_();
    await afterTranslationsLoad();
    expect(languagePicker()).toBeNull();
  });

  it("offers no picker for an approved translation with no words in it", async () => {
    translations.mockReturnValue([{ ...HINDI, patient_summary: "   " }]);
    render_();
    await afterTranslationsLoad();
    expect(languagePicker()).toBeNull();
  });

  it("offers the picker once a translation is approved", async () => {
    translations.mockReturnValue([HINDI]);
    render_();
    expect(await screen.findByTestId("article-language")).toBeTruthy();
  });

  it("shows the Hindi words when Hindi is chosen", async () => {
    translations.mockReturnValue([HINDI]);
    render_();
    await chooseHindi();
    expect(await screen.findByText(/चेहरे पर लेज़र उपचार/)).toBeTruthy();
  });

  it("marks the article as Hindi so the right typeface is used", async () => {
    // The app's own faces carry no Devanagari; without this it is tofu boxes.
    translations.mockReturnValue([HINDI]);
    render_();
    await chooseHindi();
    await waitFor(() => expect(document.querySelector('[lang="hi"]')).toBeTruthy());
  });

  it("falls back to English on an article that has no translation", async () => {
    // The language is kept while browsing - a doctor working in Hindi stays in
    // Hindi - but an article without it must not show the previous article's
    // Hindi, nor a half-translated page.
    translations.mockImplementation((id?: string) => (id === "a1" ? [HINDI] : []));
    library.mockReturnValue([ARTICLE, { ...ARTICLE, id: "a2", title: "SKIN BOOSTER" }]);
    render_();
    await chooseHindi();
    await screen.findByText(/चेहरे पर लेज़र उपचार/);

    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));
    fireEvent.click(await screen.findByText("SKIN BOOSTER"));

    await waitFor(() => expect(screen.getByText(/Facial laser treatment can reduce hair/)).toBeTruthy());
    expect(screen.queryByText(/चेहरे पर लेज़र उपचार/)).toBeNull();
    expect(languagePicker()).toBeNull();
  });

  it("hides the picker over the library, which is not the article", async () => {
    translations.mockReturnValue([HINDI]);
    render_();
    await screen.findByTestId("article-language");
    fireEvent.click(screen.getByRole("button", { name: /See other articles/ }));
    await waitFor(() => expect(languagePicker()).toBeNull());
  });
});

describe("which language the handout is printed in", () => {
  it("asks for English when nothing else was chosen", async () => {
    render_();
    fireEvent.click(await screen.findByRole("button", { name: /Print handout/ }));
    await waitFor(() => expect(printHandout).toHaveBeenCalled());
    expect((lastHandoutCall()[1] as { language?: string }).language).toBe("en");
  });

  it("asks for Hindi once Hindi is chosen", async () => {
    // The actual bug: the screen rendered Hindi and printed English.
    translations.mockReturnValue([HINDI]);
    render_();
    await chooseHindi();
    fireEvent.click(await screen.findByRole("button", { name: /Print handout/ }));
    await waitFor(() => expect(printHandout).toHaveBeenCalled());
    expect((lastHandoutCall()[1] as { language?: string }).language).toBe("hi");
  });

  it("sends the translated article, not the English one", async () => {
    translations.mockReturnValue([HINDI]);
    render_();
    await chooseHindi();
    fireEvent.click(await screen.findByRole("button", { name: /Print handout/ }));
    await waitFor(() => expect(printHandout).toHaveBeenCalled());
    expect((lastHandoutCall()[0] as { patient_summary: string }).patient_summary).toContain("लेज़र");
  });

  it("prints English for an article whose Hindi was never approved", async () => {
    // The fallback has to reach the handout too, or the sheet comes out asking
    // for a language the article has no words in.
    translations.mockImplementation((id?: string) => (id === "a1" ? [HINDI] : []));
    library.mockReturnValue([ARTICLE, { ...ARTICLE, id: "a2", title: "SKIN BOOSTER" }]);
    render_();
    await chooseHindi();
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));
    fireEvent.click(await screen.findByText("SKIN BOOSTER"));
    await waitFor(() => expect(screen.getByText(/Facial laser treatment can reduce hair/)).toBeTruthy());

    fireEvent.click(await screen.findByRole("button", { name: /Print handout/ }));
    await waitFor(() => expect(printHandout).toHaveBeenCalled());
    expect((lastHandoutCall()[1] as { language?: string }).language).toBe("en");
  });

  it("keeps the English service name off the Hindi sheet", async () => {
    // serviceName is an English string. Used as the Hindi handout's heading it
    // would put one English line at the top of an otherwise Hindi page.
    translations.mockReturnValue([HINDI]);
    render_({ serviceName: "FACE HAIR REDUCTION" });
    await chooseHindi();
    fireEvent.click(await screen.findByRole("button", { name: /Print handout/ }));
    await waitFor(() => expect(printHandout).toHaveBeenCalled());
    expect((lastHandoutCall()[1] as { serviceName?: string }).serviceName).not.toBe("FACE HAIR REDUCTION");
  });

  it("still uses the service name for the English sheet", async () => {
    render_({ serviceName: "FACE HAIR REDUCTION" });
    fireEvent.click(await screen.findByRole("button", { name: /Print handout/ }));
    await waitFor(() => expect(printHandout).toHaveBeenCalled());
    expect((lastHandoutCall()[1] as { serviceName?: string }).serviceName).toBe("FACE HAIR REDUCTION");
  });
});

describe("the line above the title", () => {
  it("is translated with everything else", async () => {
    // It used to be an English string hardcoded into the banner, sitting
    // directly above a Hindi title. The translation already existed.
    translations.mockReturnValue([HINDI]);
    render_();
    await chooseHindi();
    expect(await screen.findByText("इस इलाज में क्या होता है")).toBeTruthy();
    expect(screen.queryByText("What this treatment involves")).toBeNull();
  });

  it("stays English on the English article", async () => {
    render_();
    expect(await screen.findByText("What this treatment involves")).toBeTruthy();
  });
});
