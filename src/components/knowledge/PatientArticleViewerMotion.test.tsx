import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * The reduced-motion fallback, in a file of its own.
 *
 * framer-motion reads prefers-reduced-motion once and keeps the answer for
 * the lifetime of the module, so this cannot be flipped partway through a
 * test file that has already rendered something. Here the preference is set
 * before the first render, which is the only way to exercise the branch
 * honestly.
 *
 * It matters because the viewer reveals its sections on scroll. Without the
 * fallback a reader who has asked for no motion gets sections left at
 * opacity 0 until they scroll - which is not reduced motion, it is missing
 * content.
 */

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true, configurable: true,
    value: (q: string) => ({
      matches: q.includes("prefers-reduced-motion"), media: q, onchange: null,
      addListener: () => {}, removeListener: () => {},
      addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => {},
    }),
  });
});

const library = vi.fn(() => [] as unknown[]);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: "https://signed.test/p.png" }, error: null }) }) },
    from: () => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "is", "eq", "order"]) chain[m] = () => chain;
      (chain as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve({ data: library(), error: null });
      return chain;
    },
  },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/aiRepository", () => ({ saveAiRecord: vi.fn() }));

const ARTICLE = {
  id: "a1", title: "FACE HAIR REDUCTION", summary: "x",
  status: "published", is_active: true,
  patient_summary: "A plain explanation for the patient.",
  patient_facts: { sessions: "6–8", timeline: [{ when: "Before", what: "One." }] },
  resources: [],
};

describe("reduced motion", () => {
  it("shows every section straight away, with nothing left transparent", async () => {
    const { PatientArticleViewer } = await import("./PatientArticleViewer");
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PatientArticleViewer article={ARTICLE as never} open onOpenChange={() => {}} />
      </QueryClientProvider>,
    );

    for (const label of ["At a glance", "What happens, and when"]) {
      const node = screen.getByText(label);
      for (let el: HTMLElement | null = node; el; el = el.parentElement) {
        expect(el.style.opacity, `${label} is hidden by an ancestor`).not.toBe("0");
      }
    }
  });

  it("leaves no treatment on the shelf invisible either", async () => {
    // The shelf of other treatments reveals its tiles with a stagger. Done
    // with a static opacity class instead of the shared Reveal, a reader who
    // asked for no motion would get an empty rack mid-consultation - and the
    // defect would be invisible to every other test, because getByText does
    // not care about opacity.
    library.mockReturnValue([
      { ...ARTICLE, id: "a2", title: "SKIN BOOSTER", summary: "Hydration." },
    ]);
    const { PatientArticleViewer } = await import("./PatientArticleViewer");
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PatientArticleViewer article={ARTICLE as never} open onOpenChange={() => {}} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /see other articles/i }));

    const tile = await screen.findByText("SKIN BOOSTER");
    for (let el: HTMLElement | null = tile; el; el = el.parentElement) {
      expect(el.style.opacity, "a tile is hidden by an ancestor").not.toBe("0");
    }
  });
});
