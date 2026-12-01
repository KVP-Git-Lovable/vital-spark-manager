import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SkinProgressStrip } from "./SkinProgressStrip";
import type { SkinProgressRow } from "@/lib/skinProgress";

/**
 * The AI's figure on the patient's record.
 *
 * One place: a line above the photo grid. It was briefly in the patient
 * header too, and that was wrong - a refusal is a whole sentence ("the
 * earlier visit photographs document facial skin, while the later visit
 * photographs focus on scalp hair thinning") and it shoved the name block
 * around. A figure belongs with the photographs it came from.
 *
 * The properties that matter: a refusal never prints as a number, and a
 * patient the runner has not reached yet gets no furniture at all.
 */

const rows = vi.fn(() => [] as SkinProgressRow[]);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) chain[m] = () => chain;
      (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
        resolve({ data: rows(), error: null });
      return chain;
    },
  },
}));

const show = (photos?: { taken_at?: string | null }[]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SkinProgressStrip patientId="pat-1" photos={photos} />
    </QueryClientProvider>,
  );

/** A photograph taken at a given instant, which is all the card reads. */
const at = (iso: string) => ({ taken_at: iso });

const row = (over: Partial<SkinProgressRow> = {}): SkinProgressRow => ({
  measure: "overall", improvement: 42.4, comparable: true,
  not_comparable_reason: null, computed_at: "2026-12-01T04:00:00Z",
  area_key: "face", matched_area: null, before_day: null, after_day: null, ...over,
});

beforeEach(() => { vi.clearAllMocks(); rows.mockReturnValue([]); });

describe("above the photo grid", () => {
  it("prints both measures the clinic asked for", async () => {
    rows.mockReturnValue([
      row(),
      row({ measure: "since_last", improvement: 8 }),
    ]);
    show();
    await screen.findByText("42.4% improvement");
    expect(screen.getByText("8% improvement")).toBeTruthy();
  });

  it("gives the reason instead of a figure when the AI would not compare them", async () => {
    rows.mockReturnValue([row({
      comparable: false, improvement: null,
      not_comparable_reason: "The photos show opposite sides of the face.",
    })]);
    show();

    await screen.findByText("The photos show opposite sides of the face.");
    // A 0% here would be a lie about the same two photographs.
    expect(document.body.textContent).not.toMatch(/\d+%/);
  });

  it("renders nothing at all before the runner has reached the patient", async () => {
    const { container } = show();
    await waitFor(() => expect(container.querySelector("div")).toBeNull());
  });
});

describe("where it is rendered", () => {
  it("is on the photo grid and nowhere else", async () => {
    // It was briefly in the patient header as well. A refusal is a full
    // sentence, and in a header built for "P-084A0 Male Age 40" it pushed
    // the name block around - which is how the clinic found it.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/pages/PatientDetail.tsx", "utf8");
    const uses = src.match(/<SkinProgressStrip[^>]*\/>/g) ?? [];
    // One placement, and it is handed the photographs the tab already has
    // rather than running a second query to find out whether the patient
    // can be measured at all.
    expect(uses).toEqual(["<SkinProgressStrip patientId={id!} photos={photos} />"]);
  });
});

describe("a patient treated for more than one thing", () => {
  // The whole reason this card exists. Kiran Shetty had a facial in
  // September and a hair treatment in November; one percentage with nothing
  // to say which it measured answered neither question.
  const scalp = row({
    measure: "since_last", improvement: 20, area_key: "scalp",
    matched_area: "crown of the scalp", before_day: "2026-10-28", after_day: "2026-11-30",
  });
  const face = row({
    measure: "overall", improvement: 45, area_key: "face",
    matched_area: "left cheek and jawline", before_day: "2026-05-19", after_day: "2026-11-30",
  });

  it("gives each area its own block, with its own figure", async () => {
    rows.mockReturnValue([scalp, face]);
    show();

    await screen.findByText("Scalp");
    expect(screen.getByText("Face")).toBeTruthy();
    expect(screen.getByText("20% improvement")).toBeTruthy();
    expect(screen.getByText("45% improvement")).toBeTruthy();
  });

  it("shows the AI's own words for what it compared", async () => {
    // "Scalp" says which shelf; "crown of the scalp" says what it actually
    // looked at, which is what a doctor needs to trust the number.
    rows.mockReturnValue([scalp, face]);
    show();

    await screen.findByText("crown of the scalp");
    expect(screen.getByText("left cheek and jawline")).toBeTruthy();
  });

  it("says which two visits each figure spans", async () => {
    rows.mockReturnValue([scalp, face]);
    show();
    await screen.findByText("28 Oct 2026 → 30 Nov 2026");
    expect(screen.getByText("19 May 2026 → 30 Nov 2026")).toBeTruthy();
  });

  it("keeps the areas in a fixed order, so the card does not reshuffle", async () => {
    rows.mockReturnValue([scalp, face]);
    show();
    await screen.findByText("Scalp");
    const seen = screen.getAllByText(/^(Face|Scalp)$/).map((n) => n.textContent);
    expect(seen).toEqual(["Face", "Scalp"]);
  });

  it("puts both measures of one area under that one heading", async () => {
    rows.mockReturnValue([
      scalp,
      row({ measure: "overall", improvement: 60, area_key: "scalp", matched_area: "crown of the scalp" }),
    ]);
    show();

    await screen.findByText("Scalp");
    expect(screen.getAllByText("Scalp")).toHaveLength(1);
    expect(screen.getByText("60% improvement")).toBeTruthy();
    expect(screen.getByText("20% improvement")).toBeTruthy();
  });

  it("still prints a refusal's sentence instead of a number", async () => {
    rows.mockReturnValue([
      face,
      row({
        measure: "overall", improvement: null, comparable: false, area_key: "other",
        not_comparable_reason: "The earlier visit documents facial skin, the later one scalp hair thinning.",
      }),
    ]);
    show();

    await screen.findByText("The earlier visit documents facial skin, the later one scalp hair thinning.");
    // The scored area keeps its figure; the refusal gets none of its own.
    expect(screen.getByText("45% improvement")).toBeTruthy();
    expect(screen.getAllByText(/\d+% improvement/)).toHaveLength(1);
    // And no bar either. A bar sitting at zero reads as "measured, no
    // change" on a pair nobody could measure - the same lie as a 0%.
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
  });
});

describe("areas measured over different stretches of history", () => {
  // Kiran Shetty's real shape: his face was treated in 2023 and his scalp in
  // 2026, so the two figures span completely different years. The dates are
  // what make that legible rather than confusing.
  const face = row({
    measure: "overall", improvement: 55, area_key: "face",
    matched_area: "left cheek", before_day: "2023-07-05", after_day: "2026-05-27",
  });
  const scalp = row({
    measure: "since_last", improvement: 20, area_key: "scalp",
    matched_area: "crown of the scalp", before_day: "2026-10-28", after_day: "2026-11-30",
  });

  it("gives each area its own dates, not the patient's first and last visit", async () => {
    rows.mockReturnValue([face, scalp]);
    show();

    await screen.findByText("5 Jul 2023 → 27 May 2026");
    expect(screen.getByText("28 Oct 2026 → 30 Nov 2026")).toBeTruthy();
    // Both figures stand; neither is anchored to the same visit.
    expect(screen.getByText("55% improvement")).toBeTruthy();
    expect(screen.getByText("20% improvement")).toBeTruthy();
  });

  it("shows an area the patient has moved on from, rather than dropping it", async () => {
    // His face has not been photographed since May. That figure is still
    // true, and its dates say so - hiding it would lose the history.
    rows.mockReturnValue([face, scalp]);
    show();

    await screen.findByText("Face");
    expect(screen.getByText("Scalp")).toBeTruthy();
  });
});

describe("before anything has been measured", () => {
  // The clinic chose not to backfill, so 53 figures exist against 2,954
  // eligible patients. Rendering nothing left them asking twice where the
  // feature had gone.
  beforeEach(() => rows.mockReturnValue([]));

  it("says it has not run yet, and never shows a figure for it", async () => {
    show([at("2026-10-28T06:00:00Z"), at("2026-11-30T06:00:00Z")]);

    await screen.findByText("Not measured yet");
    expect(screen.getByText(/photographs from 2 visits/i)).toBeTruthy();
    // Last seen in November, and these tests do not run in November: the
    // nightly job is scoped to the day's visits, so this patient waits for
    // their next one. Saying "tonight" here is what misled the clinic.
    expect(screen.getByText(/night after this patient's next visit/i)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/calculated tonight/i);
    // An empty state printing 0% would be the same lie the refusal wording
    // exists to avoid.
    expect(document.body.textContent).not.toMatch(/\d+% improvement/);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("says plainly when there is nothing to compare, rather than implying a wait", async () => {
    // One visit is not pending - it will not happen until the patient comes
    // back. 3,015 of the 5,969 patients with photographs are here.
    show([at("2026-11-30T05:00:00Z"), at("2026-11-30T09:00:00Z")]);

    await screen.findByText("Nothing to compare yet");
    expect(screen.getByText(/from one visit/i)).toBeTruthy();
    expect(screen.queryByText("Not measured yet")).toBeNull();
  });

  it("says tonight only for a patient photographed today", async () => {
    // The one case where "overnight" is the truth: the job picks up whoever
    // was photographed that day, so this patient really is measured tonight.
    const today = new Date().toISOString();
    show([at("2024-01-02T06:00:00Z"), { taken_at: today }]);

    await screen.findByText("Not measured yet");
    expect(screen.getByText(/calculated tonight/i)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/next visit/i);
  });

  it("stays out of the way entirely when the patient has no photographs", async () => {
    const { container } = show([]);
    await waitFor(() => expect(container.querySelector("div")).toBeNull());
  });
});

describe("once a figure exists", () => {
  it("shows the figures and no placeholder beside them", async () => {
    rows.mockReturnValue([row({ area_key: "scalp", matched_area: "crown of the scalp" })]);
    show([at("2026-10-28T06:00:00Z"), at("2026-11-30T06:00:00Z")]);

    await screen.findByText("42.4% improvement");
    expect(screen.queryByText("Not measured yet")).toBeNull();
    expect(screen.queryByText("Nothing to compare yet")).toBeNull();
  });
});

describe("a refusal is not a body area", () => {
  // A refusal carries area_key 'other', so grouping it with the figures
  // filed it under a heading reading "Other areas" - an anatomical region
  // with its number missing, rather than "these could not be compared".
  // That is what the clinic was looking at when they asked why some
  // patients show nothing at all.
  const refusal = row({
    measure: "overall", improvement: null, comparable: false, area_key: "other",
    matched_area: null, before_day: "2022-10-05", after_day: "2026-11-30",
    not_comparable_reason: "The earlier photographs show the facial cheeks and forehead, while the later photograph shows the anterior neck.",
  });

  it("heads a refusal-only card with what it is, never with an area", async () => {
    rows.mockReturnValue([refusal]);
    show([at("2026-10-28T06:00:00Z"), at("2026-11-30T06:00:00Z")]);

    await screen.findByText("Could not compare");
    expect(screen.getByText(/facial cheeks and forehead/i)).toBeTruthy();
    expect(screen.queryByText(/other areas/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/\d+% improvement/);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("keeps a refusal out of the area blocks when there are figures too", async () => {
    rows.mockReturnValue([
      row({ measure: "overall", improvement: 60, area_key: "scalp", matched_area: "crown of the scalp" }),
      refusal,
    ]);
    show([at("2026-10-28T06:00:00Z"), at("2026-11-30T06:00:00Z")]);

    await screen.findByText("Scalp");
    expect(screen.getByText("60% improvement")).toBeTruthy();
    expect(screen.getByText("Could not compare")).toBeTruthy();
    // The refusal sits in its own block, not inside the scalp one.
    const scalpBlock = screen.getByText("Scalp").closest("div")!;
    expect(scalpBlock.textContent).not.toMatch(/facial cheeks and forehead/i);
  });

  it("still files a SCORED figure under Other areas, which is a real bucket", async () => {
    // 'other' is where an area outside the fixed list goes. A figure there
    // is a genuine measurement and must keep its heading.
    rows.mockReturnValue([
      row({ measure: "overall", improvement: 30, area_key: "other", matched_area: "left flank" }),
    ]);
    show([at("2026-10-28T06:00:00Z"), at("2026-11-30T06:00:00Z")]);

    await screen.findByText("Other areas");
    expect(screen.getByText("left flank")).toBeTruthy();
    expect(screen.getByText("30% improvement")).toBeTruthy();
    expect(screen.queryByText("Could not compare")).toBeNull();
  });
});
