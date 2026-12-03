import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ClinicalGuidelines } from "./ClinicalGuidelines";

/**
 * The knowledge panel on a prescription, which is where a doctor is standing
 * when they decide to turn the monitor round.
 *
 * Two things are under test. How many clicks that takes - it used to be two,
 * expand the article and then find "Show patient view" inside the clinical
 * protocol, with a patient sitting there waiting. And WHERE it opens: a real
 * tab, not a dialog over this one. The dialog could not be left beside the
 * consult, moved to the second screen, or reopened from history.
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

vi.mock("./ArticleContent", () => ({ ArticleContent: () => <div>{CLINICAL_TEXT}</div> }));
vi.mock("./ArticleEngagement", () => ({
  ArticleEngagement: () => <div>feedback</div>,
  EngagementMeter: () => <div>meter</div>,
}));
vi.mock("react-router-dom", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a> }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

/** Whether this render is pretending to be inside the Lovable editor's frame. */
const embedded = vi.fn(() => false);
vi.mock("@/lib/embeddedPreview", () => ({
  isEmbedded: () => embedded(),
  EMBEDDED_WHATSAPP_NOTICE: "",
  EMBEDDED_WHATSAPP_DETAIL: "",
}));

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

const opened = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  articles.mockReturnValue([ARTICLE]);
  embedded.mockReturnValue(false);
  vi.stubGlobal("open", opened);
});

describe("turning the screen round", () => {
  it("opens the patient version from the title, in one click", async () => {
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
    expect(opened).toHaveBeenCalledTimes(1);
    const url = new URL(opened.mock.calls[0][0] as string, "https://x");
    expect(url.pathname).toBe("/knowledge/a1/patient");
    expect(url.searchParams.get("service")).toBe("EXCIMER - All ages - All genders");
  });

  it("carries the patient, so the sheet can be sent to them", async () => {
    // Without it the page has nobody to send to and hides the WhatsApp button.
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
    const url = new URL(opened.mock.calls[0][0] as string, "https://x");
    expect(url.searchParams.get("patient")).toBe("p1");
  });

  it("opens it in a tab of its own, not over this screen", async () => {
    // The whole point of the change: a dialog could not be left open beside
    // the consult or moved to the second monitor.
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
    expect(opened.mock.calls[0][1]).toBe("_blank");
    expect(opened.mock.calls[0][2]).toContain("noopener");
  });

  it("offers a named button for it as well as the title", async () => {
    // The title alone works for somebody who already knows it does. The
    // button is what tells everybody else the patient version exists.
    render_();
    fireEvent.click(await screen.findByTestId("show-patient-version"));
    expect(opened.mock.calls[0][0]).toContain("/knowledge/a1/patient");
  });

  it("does not make the doctor read the protocol on the way there", async () => {
    // The old route expanded the clinical text first and hid the button
    // inside it. The patient is in the room; this has to be direct.
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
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
    // ...and that is not the patient version.
    expect(opened).not.toHaveBeenCalled();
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
    expect(opened).not.toHaveBeenCalled();
  });

  it("does not offer the patient-version button at all", async () => {
    articles.mockReturnValue([{ ...ARTICLE, patient_summary: "", patient_facts: {} }]);
    render_();
    await screen.findByTestId("patient-view-toggle");
    expect(screen.queryByTestId("show-patient-version")).toBeNull();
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

/**
 * Inside the Lovable editor's preview panel a new tab CANNOT carry the session:
 * the brokered session is mirrored into the partitioned third-party storage
 * bucket, which a top-level tab does not read, and the popup inherits the
 * iframe's sandbox, where localStorage throws outright. The tab opened signed
 * out every time and dropped whoever clicked onto the dashboard. So there it
 * opens in place instead - which is honest, and is what this panel did before
 * the page existed.
 */
describe("in the editor's preview, where a tab cannot carry the session", () => {
  it("opens the patient version in place rather than in a tab", async () => {
    embedded.mockReturnValue(true);
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
    expect(await screen.findByText(ARTICLE.patient_summary)).toBeInTheDocument();
    expect(opened).not.toHaveBeenCalled();
  });

  it("does the same from the named button", async () => {
    embedded.mockReturnValue(true);
    render_();
    fireEvent.click(await screen.findByTestId("show-patient-version"));
    expect(await screen.findByText(ARTICLE.patient_summary)).toBeInTheDocument();
    expect(opened).not.toHaveBeenCalled();
  });

  it("shows nothing in place until somebody asks", async () => {
    embedded.mockReturnValue(true);
    render_();
    await screen.findByTestId("patient-view-toggle");
    expect(screen.queryByText(ARTICLE.patient_summary)).toBeNull();
  });

  it("leaves the real browser opening a real tab", async () => {
    // The clinic's own path, and the one that already worked. Nothing in the
    // fix may quietly turn it into a dialog.
    render_();
    fireEvent.click(await screen.findByTestId("patient-view-toggle"));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(ARTICLE.patient_summary)).toBeNull();
  });
});
