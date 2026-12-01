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

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SkinProgressStrip patientId="pat-1" />
    </QueryClientProvider>,
  );

const row = (over: Partial<SkinProgressRow> = {}): SkinProgressRow => ({
  measure: "overall", improvement: 42.4, comparable: true,
  not_comparable_reason: null, computed_at: "2026-12-01T04:00:00Z", ...over,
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
    expect(uses).toEqual(["<SkinProgressStrip patientId={id!} />"]);
  });
});
