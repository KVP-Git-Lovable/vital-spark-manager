import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ClinicalGuidelines } from "./ClinicalGuidelines";

/**
 * The knowledge panel on a prescription, which is where a doctor is standing
 * when they decide to turn the monitor round.
 *
 * The behaviour under test is how many clicks that takes. It used to be two -
 * expand the article, then find "Show patient view" inside the clinical
 * protocol - with a patient sitting there waiting. The title now does it.
 */

const CLINICAL_TEXT = "Protocol: 308nm, twice weekly";

const articles = vi.fn((): unknown[] => []);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "order"]) chain[m] = () => chain;
      chain.single = async () => ({ data: { date_of_birth: "1990-01-01", gender: "female" }, error: null });
      (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
        resolve({ data: table === "knowledge_articles" ? articles() : [], error: null });
      return chain;
    },
  },
}));

vi.mock("@/hooks/useKnowledge", () => ({
  useKnowledgeCategories: () => ({ data: [{ id: "c1", name: "Phototherapy", is_active: true }] }),
  useKnowledgeStats: () => ({ data: [] }),
}));

// Stood in for, so a click on the title is observable without dragging the
// whole viewer and its own queries into this test.
vi.mock("./PatientArticleViewer", () => ({
  PatientArticleViewer: ({ open, article }: { open: boolean; article: { title: string } | null }) =>
    open ? <div data-testid="patient-view">Patient view: {article?.title}</div> : null,
}));
vi.mock("./ArticleContent", () => ({ ArticleContent: () => <div>{CLINICAL_TEXT}</div> }));
vi.mock("./ArticleEngagement", () => ({
  ArticleEngagement: () => <div>feedback</div>,
  EngagementMeter: () => <div>meter</div>,
}));
vi.mock("react-router-dom", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a> }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const ARTICLE = {
  id: "a1",
  service_id: "s1",
  category_id: "c1",
  title: "EXCIMER - All ages - All genders",
  summary: "Targeted phototherapy for vitiligo.",
  status: "published",
  is_active: true,
  is_critical: false,
  gender: "both",
  age_rule: "all_ages",
  min_age: null,
  max_age: null,
  patient_summary: "Excimer treats small patches of pale skin with a focused light.",
  patient_facts: {},
  pre_post_care: "Avoid sun for a day.",
  clinical_protocol: CLINICAL_TEXT,
  resources: [],
};

const render_ = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ClinicalGuidelines patientId="p1" serviceIds={["s1"]} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  articles.mockReturnValue([ARTICLE]);
});

describe("turning the screen round", () => {
  it("opens the patient view from the title, in one click", async () => {
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
    expect(await screen.findByTestId("patient-view")).toHaveTextContent("EXCIMER");
  });

  it("does not make the doctor read the protocol on the way there", async () => {
    // The old route expanded the clinical text first and hid the button
    // inside it. The patient is in the room; this has to be direct.
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
    await screen.findByTestId("patient-view");
    expect(screen.queryByText(CLINICAL_TEXT)).toBeNull();
  });

  it("shows nothing clinical until somebody asks for it", async () => {
    render_();
    await screen.findByTestId("patient-view-toggle");
    expect(screen.queryByText(CLINICAL_TEXT)).toBeNull();
    expect(screen.queryByText("feedback")).toBeNull();
  });
});

describe("the clinical detail, still reachable", () => {
  it("opens behind its own control", async () => {
    render_();
    fireEvent.click(await screen.findByRole("button", { name: /Clinical detail/ }));
    expect(await screen.findByText(CLINICAL_TEXT)).toBeInTheDocument();
    // ...and that is not the patient view.
    expect(screen.queryByTestId("patient-view")).toBeNull();
  });

  it("closes again", async () => {
    render_();
    const toggle = await screen.findByRole("button", { name: /Clinical detail/ });
    fireEvent.click(toggle);
    await screen.findByText(CLINICAL_TEXT);
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByText(CLINICAL_TEXT)).toBeNull());
  });

  it("says whether it is open, for a screen reader", async () => {
    render_();
    const toggle = await screen.findByRole("button", { name: /Clinical detail/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "true"));
  });
});

describe("an article with nothing written for the patient", () => {
  it("falls back to opening the clinical detail from the title", async () => {
    // There is nothing to turn the screen round to, so the title does the
    // only useful thing instead of opening an empty screen at a patient.
    articles.mockReturnValue([{ ...ARTICLE, patient_summary: "", patient_facts: {} }]);
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
    expect(await screen.findByText(CLINICAL_TEXT)).toBeInTheDocument();
    expect(screen.queryByTestId("patient-view")).toBeNull();
  });

  it("offers no handout either", async () => {
    articles.mockReturnValue([{ ...ARTICLE, patient_summary: "", patient_facts: {} }]);
    render_();
    fireEvent.click(await screen.findByRole("button", { name: /Clinical detail/ }));
    await screen.findByText(CLINICAL_TEXT);
    expect(screen.queryByRole("button", { name: /Print handout/ })).toBeNull();
  });

  it("still offers the handout when there is a patient version", async () => {
    render_();
    fireEvent.click(await screen.findByRole("button", { name: /Clinical detail/ }));
    expect(await screen.findByRole("button", { name: /Print handout/ })).toBeInTheDocument();
  });
});
