import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import PatientArticlePage from "./PatientArticlePage";

/**
 * The page the doctor turns the monitor round to.
 *
 * Two things are worth proving. That an unapproved translation is never
 * offered - the database hides drafts from most staff, but a doctor who may
 * see them is exactly the person standing here with a patient. And that the
 * page asks the database for the columns it renders: a mocked test hands those
 * fields in whatever the query says, which is precisely how the Patient
 * Recommendation photographs shipped empty.
 */

const ARTICLE = {
  id: "a1",
  title: "Face hair reduction",
  status: "published",
  is_active: true,
  patient_summary: "Laser treatment makes hair grow back finer.",
  patient_facts: { sessions: "6 to 8 sessions" },
  resources: [],
  service_id: "s1",
  revision: 4,
};

const translations = vi.fn((): unknown[] => []);
const articleRow = vi.fn((): unknown => ARTICLE);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "order"]) chain[m] = () => chain;
      chain.maybeSingle = async () => ({
        data: table === "patients" ? { date_of_birth: "1990-01-01", gender: "female" } : articleRow(),
        error: null,
      });
      (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
        resolve({ data: table === "knowledge_article_translations" ? translations() : [], error: null });
      return chain;
    },
  },
}));

vi.mock("@/components/knowledge/PatientArticleViewer", () => ({
  ClinicMark: () => <div>clinic</div>,
  OtherArticles: ({ age, gender, onPick, onBack }: {
    age: number | null; gender?: string | null;
    onPick: (a: { id: string; title: string }) => void; onBack: () => void;
  }) => (
    <div data-testid="library">
      library for {String(age)} {String(gender)}
      <button onClick={() => onPick({ id: "a2", title: "Chemical Peel" })}>pick another</button>
      <button onClick={onBack}>back</button>
    </div>
  ),
  PatientArticleBody: ({ article }: { article: { title: string; patient_summary: string } }) => (
    <div data-testid="body">
      <h1>{article.title}</h1>
      <p>{article.patient_summary}</p>
    </div>
  ),
}));
vi.mock("@/components/shared/AppLoadingScreen", () => ({ AppLoadingScreen: () => <div>loading</div> }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
const search = vi.fn(() => "service=Laser%20Toning%20Treatment&patient=p1");
const navigated = vi.fn();
vi.mock("@/lib/router-compat", () => ({
  useParams: () => ({ id: "a1" }),
  useSearchParams: () => [new URLSearchParams(search())],
  useNavigate: () => navigated,
}));

const KANNADA = "ಲೇಸರ್ ಚಿಕಿತ್ಸೆ ಕೂದಲನ್ನು ತೆಳುವಾಗಿಸುತ್ತದೆ.";
const kn = (over: Record<string, unknown> = {}) => ({
  id: "t1", language: "kn", title: "ಮುಖದ ಕೂದಲು", patient_summary: KANNADA,
  patient_facts: {}, status: "approved", source_revision: 4, approved_at: "2026-12-01", ...over,
});

const render_ = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PatientArticlePage />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  translations.mockReturnValue([]);
  articleRow.mockReturnValue(ARTICLE);
  search.mockReturnValue("service=Laser%20Toning%20Treatment&patient=p1");
});

describe("sending it to the patient", () => {
  it("offers the WhatsApp button when there is a patient in the room", async () => {
    render_();
    expect(await screen.findByTestId("share-handout")).toBeInTheDocument();
  });

  it("hides it when the page was opened without one", async () => {
    // Reached from the knowledge list rather than a consult: there is nobody
    // to send to, and a button that can only fail is worse than no button.
    search.mockReturnValue("service=Laser%20Toning%20Treatment");
    render_();
    await screen.findByTestId("body");
    expect(screen.queryByTestId("share-handout")).toBeNull();
  });

  it("hides it on an article with no patient version", async () => {
    articleRow.mockReturnValue({ ...ARTICLE, patient_summary: "", patient_facts: {} });
    render_();
    await screen.findByText(/no patient version/i);
    expect(screen.queryByTestId("share-handout")).toBeNull();
  });
});

describe("the language a patient reads it in", () => {
  it("offers no dropdown when English is all there is", async () => {
    render_();
    await screen.findByTestId("body");
    expect(screen.queryByTestId("article-language")).toBeNull();
  });

  it("offers one once a translation is approved", async () => {
    translations.mockReturnValue([kn()]);
    render_();
    expect(await screen.findByTestId("article-language")).toBeInTheDocument();
  });

  it("does not offer a language whose translation is only a draft", async () => {
    // The reviewer may see drafts. The patient in front of them must not.
    translations.mockReturnValue([kn({ status: "draft" })]);
    render_();
    await screen.findByTestId("body");
    expect(screen.queryByTestId("article-language")).toBeNull();
  });

  it("still shows the English article when only a draft exists", async () => {
    translations.mockReturnValue([kn({ status: "draft" })]);
    render_();
    expect(await screen.findByText(ARTICLE.patient_summary)).toBeInTheDocument();
    expect(screen.queryByText(KANNADA)).toBeNull();
  });

  it("opens on English, not on whichever translation happens to exist", async () => {
    translations.mockReturnValue([kn()]);
    render_();
    expect(await screen.findByText(ARTICLE.patient_summary)).toBeInTheDocument();
  });
});

describe("an article with no patient version", () => {
  it("says so plainly, with nothing clinical on the page", async () => {
    // Both, because fact cards alone still count as a patient version -
    // see hasPatientSummary in src/lib/patientSummary.ts.
    articleRow.mockReturnValue({ ...ARTICLE, patient_summary: "", patient_facts: {} });
    render_();
    expect(await screen.findByText(/no patient version/i)).toBeInTheDocument();
    expect(screen.queryByTestId("body")).toBeNull();
  });

  it("does not open it for an unpublished article either", async () => {
    articleRow.mockReturnValue({ ...ARTICLE, status: "draft" });
    render_();
    expect(await screen.findByText(/no patient version/i)).toBeInTheDocument();
  });
});

describe("what it asks the database for", () => {
  /**
   * Source text, not behaviour. The mock above resolves whatever the component
   * asks for, so a column missing from a real select is invisible to every
   * other test in this file.
   *
   * PatientVersion, not the page: the page is route plumbing now, and the
   * screen it renders is shared with the in-place version in the editor
   * preview. The queries live with the screen.
   */
  const source = readFileSync("src/components/knowledge/PatientVersion.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("fetches the whole article rather than a list of columns to forget one from", () => {
    expect(source).toContain('.from("knowledge_articles")');
    expect(source).toContain('.select("*")');
  });

  it("asks for every translation column it renders or decides on", () => {
    const select = source.match(/knowledge_article_translations"\)\s*\.select\("([^"]+)"\)/);
    expect(select).not.toBeNull();
    const columns = select![1].split(",").map((c) => c.trim());
    for (const needed of ["language", "title", "patient_summary", "patient_facts", "status"]) {
      expect(columns).toContain(needed);
    }
  });

  it("does not render a trashed article", () => {
    expect(source).toContain('.is("deleted_at", null)');
  });
});

/**
 * "See other articles" was the one thing lost when the dialog became a page.
 * The clinic asked for the patient tab to carry the article, a share button and
 * other articles; the first two moved across and this did not.
 */
describe("the rest of the library", () => {
  it("is not in the way until somebody asks for it", async () => {
    render_();
    await screen.findByTestId("body");
    expect(screen.queryByTestId("library")).toBeNull();
  });

  it("opens from the header, over the article", async () => {
    render_();
    fireEvent.click(await screen.findByTestId("other-articles"));
    expect(await screen.findByTestId("library")).toBeInTheDocument();
    expect(screen.queryByTestId("body")).toBeNull();
  });

  it("closes again from the same button", async () => {
    render_();
    const toggle = await screen.findByTestId("other-articles");
    fireEvent.click(toggle);
    await screen.findByTestId("library");
    fireEvent.click(toggle);
    expect(await screen.findByTestId("body")).toBeInTheDocument();
  });

  it("takes the article's own controls off the header while it is covering it", async () => {
    // Print handout over a grid of other articles would print something that
    // is not on the screen.
    render_();
    expect(await screen.findByTestId("share-handout")).toBeInTheDocument();
    fireEvent.click(await screen.findByTestId("other-articles"));
    await screen.findByTestId("library");
    expect(screen.queryByTestId("share-handout")).toBeNull();
    expect(screen.queryByRole("button", { name: /Print handout/ })).toBeNull();
  });

  it("brings them back when the library closes", async () => {
    render_();
    const toggle = await screen.findByTestId("other-articles");
    fireEvent.click(toggle);
    await screen.findByTestId("library");
    fireEvent.click(toggle);
    expect(await screen.findByTestId("share-handout")).toBeInTheDocument();
  });

  it("says who is in the room, so it can mark what suits them", async () => {
    // Age and gender come from ?patient=, the same two columns the clinical
    // panel reads. Without them the grid drops its "Suited to this patient"
    // heading rather than guessing.
    render_();
    fireEvent.click(await screen.findByTestId("other-articles"));
    expect(await screen.findByText(/library for 36 female/)).toBeInTheDocument();
  });

  it("asks for nobody when the URL carries no patient", async () => {
    search.mockReturnValue("service=Laser%20Toning%20Treatment");
    render_();
    fireEvent.click(await screen.findByTestId("other-articles"));
    expect(await screen.findByText(/library for null undefined/)).toBeInTheDocument();
  });

  it("navigates to the article that was picked, rather than swapping it in place", async () => {
    // A page has an address: the doctor can go back to the first article, and
    // a reload still shows what is on the screen.
    render_();
    fireEvent.click(await screen.findByTestId("other-articles"));
    fireEvent.click(await screen.findByText("pick another"));
    expect(navigated).toHaveBeenCalledTimes(1);
    const url = new URL(navigated.mock.calls[0][0] as string, "https://x");
    expect(url.pathname).toBe("/knowledge/a2/patient");
    expect(url.searchParams.get("service")).toBe("Chemical Peel");
    // ...and the patient stays in scope, so the sheet can still be sent.
    expect(url.searchParams.get("patient")).toBe("p1");
  });

  it("leaves the library once an article is picked", async () => {
    render_();
    fireEvent.click(await screen.findByTestId("other-articles"));
    fireEvent.click(await screen.findByText("pick another"));
    expect(await screen.findByTestId("body")).toBeInTheDocument();
  });
});
