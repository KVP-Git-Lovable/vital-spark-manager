import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SkinProgressStrip } from "./SkinProgressStrip";
import type { SkinProgressRow } from "@/lib/skinProgress";

/**
 * The AI's figure on the patient's record.
 *
 * Two places now - a line above the photo grid, and one line in the patient
 * header - and the properties that matter are the same in both: a refusal
 * never prints as a number, and a patient the runner has not reached yet
 * gets no furniture at all.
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

const show = (variant?: "card" | "inline") =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SkinProgressStrip patientId="pat-1" variant={variant} />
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

describe("in the patient header", () => {
  it("shows the overall figure on one line", async () => {
    rows.mockReturnValue([row(), row({ measure: "since_last", improvement: 8 })]);
    show("inline");

    await screen.findByText("42.4% improvement");
    // The header is a tight line already - the second measure belongs on the
    // Photos tab, not here.
    expect(screen.queryByText("8% improvement")).toBeNull();
  });

  it("says a refusal rather than going quiet about it", async () => {
    // "Not measured yet" and "the AI would not compare these" are different
    // things, and a clinician should not have to open a tab to tell them
    // apart.
    rows.mockReturnValue([row({
      comparable: false, improvement: null,
      not_comparable_reason: "The photos show opposite sides of the face.",
    })]);
    show("inline");

    await screen.findByText("The photos show opposite sides of the face.");
    expect(document.body.textContent).not.toMatch(/\d+%/);
  });

  it("stays out of the header entirely when there is nothing to say", async () => {
    const { container } = show("inline");
    await waitFor(() => expect(container.querySelector("div")).toBeNull());
  });

  it("is the variant the patient page actually asks for", async () => {
    // A default-variant strip in the header would drop a bordered card into
    // the middle of the name block.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/pages/PatientDetail.tsx", "utf8");
    expect(src).toMatch(/<SkinProgressStrip patientId=\{id!\} variant="inline" \/>/);
    expect(src).toMatch(/<SkinProgressStrip patientId=\{id!\} \/>/);
  });
});
