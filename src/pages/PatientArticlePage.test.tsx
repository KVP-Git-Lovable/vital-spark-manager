import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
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
      chain.maybeSingle = async () => ({ data: articleRow(), error: null });
      (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
        resolve({ data: table === "knowledge_article_translations" ? translations() : [], error: null });
      return chain;
    },
  },
}));

vi.mock("@/components/knowledge/PatientArticleViewer", () => ({
  ClinicMark: () => <div>clinic</div>,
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
vi.mock("react-router-dom", () => ({
  useParams: () => ({ id: "a1" }),
  useSearchParams: () => [new URLSearchParams(search())],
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
   */
  const source = readFileSync("src/pages/PatientArticlePage.tsx", "utf8")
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
