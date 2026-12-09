import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MASK_RECIPE } from "@/lib/maskPhoto";

const maskRows = vi.fn((): unknown[] => []);
const frameRows = vi.fn((): unknown[] => []);
const invoke = vi.fn();
const insert = vi.fn();
const update = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    from: (table: string) => ({
      select: () => ({
        in: async () => ({
          data: table === "patient_photo_masks" ? maskRows() : frameRows(),
          error: null,
        }),
      }),
      insert: (...args: unknown[]) => insert(...args),
      update: (...args: unknown[]) => update(...args),
    }),
  },
}));

import { usePhotoPreparation } from "./usePhotoPreparation";

const FRAME = {
  photo_id: "photo-1",
  outcome: "framed",
  box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
};

describe("usePhotoPreparation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frameRows.mockReturnValue([FRAME]);
    insert.mockResolvedValue({ error: null });
    update.mockReturnValue({ eq: vi.fn(async () => ({ error: null })) });
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {children}
    </QueryClientProvider>
  );

  it("keeps an existing legacy masked photo visible while its replacement is drawn", async () => {
    maskRows.mockReturnValue([{
      photo_id: "photo-1",
      outcome: "masked",
      masked_url: "https://example.test/existing-mask.jpg",
      mask_recipe: null,
      confirmed_no_face_at: null,
    }]);

    const { result } = renderHook(() => usePhotoPreparation([
      { id: "photo-1", area: "face", needsMask: false },
    ]), { wrapper });

    await waitFor(() => {
      expect(result.current.byPhoto.get("photo-1")?.maskedUrl)
        .toBe("https://example.test/existing-mask.jpg");
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("updates an existing outcome when a legacy mask is redrawn", async () => {
    maskRows.mockReturnValue([{
      photo_id: "photo-1",
      outcome: "masked",
      masked_url: "https://example.test/existing-mask.jpg",
      mask_recipe: null,
      confirmed_no_face_at: null,
    }]);
    invoke.mockResolvedValue({ data: { boxes: { faceFound: false } }, error: null });
    insert.mockResolvedValue({ error: { code: "23505", message: "duplicate photo" } });
    const eq = vi.fn(async () => ({ error: null }));
    update.mockReturnValue({ eq });

    renderHook(() => usePhotoPreparation([
      { id: "photo-1", area: "face", needsMask: true },
    ]), { wrapper });

    await waitFor(() => expect(update).toHaveBeenCalledWith({
      mask_recipe: MASK_RECIPE,
      outcome: "no_face",
      model: undefined,
    }));
    expect(eq).toHaveBeenCalledWith("photo_id", "photo-1");
  });

  it("uses a masked photo produced by the current recipe", async () => {
    maskRows.mockReturnValue([{
      photo_id: "photo-1",
      outcome: "masked",
      masked_url: "https://example.test/current-mask.jpg",
      mask_recipe: MASK_RECIPE,
      confirmed_no_face_at: null,
    }]);

    const { result } = renderHook(() => usePhotoPreparation([
      { id: "photo-1", area: "face", needsMask: false },
    ]), { wrapper });

    await waitFor(() => {
      expect(result.current.byPhoto.get("photo-1")?.maskedUrl)
        .toBe("https://example.test/current-mask.jpg");
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  const isFrame = (values: unknown) => !!values && typeof values === "object" && "box" in values;

  it("does not call a photograph failed because another pass framed it first", async () => {
    frameRows.mockReturnValue([]);
    maskRows.mockReturnValue([]);
    invoke.mockResolvedValue({ data: { boxes: { faceFound: false } }, error: null });
    insert.mockImplementation(async (values: unknown) => (
      isFrame(values) ? { error: { code: "23505", message: "duplicate frame" } } : { error: null }
    ));

    renderHook(() => usePhotoPreparation([
      { id: "photo-1", area: "face", needsMask: true },
    ]), { wrapper });

    // The cover is still attempted, and what it found is what gets recorded.
    await waitFor(() => expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ photo_id: "photo-1", outcome: "no_face" })));
    expect(insert).not.toHaveBeenCalledWith(expect.objectContaining({ outcome: "failed" }));
    expect(update).not.toHaveBeenCalled();
  });

  it("never writes a failure over a cover that has been drawn", async () => {
    frameRows.mockReturnValue([]);
    maskRows.mockReturnValue([]);
    invoke.mockResolvedValue({ data: null, error: { message: "boom" } });
    // The other pass has already written this photograph's row.
    insert.mockImplementation(async (values: unknown) => (
      isFrame(values) ? { error: null } : { error: { code: "23505", message: "duplicate photo" } }
    ));
    const neq = vi.fn(async () => ({ error: null }));
    const eq = vi.fn(() => ({ neq }));
    update.mockReturnValue({ eq });

    renderHook(() => usePhotoPreparation([
      { id: "photo-1", area: "face", needsMask: true },
    ]), { wrapper });

    await waitFor(() => expect(neq).toHaveBeenCalledWith("outcome", "masked"));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ outcome: "failed", reason: "boom" }));
    expect(eq).toHaveBeenCalledWith("photo_id", "photo-1");
  });

  it("records what a database refusal actually said", async () => {
    frameRows.mockReturnValue([]);
    maskRows.mockReturnValue([]);
    // Not an Error: this is the shape the database client rejects with.
    invoke.mockRejectedValue({ code: "42501", message: "permission denied for table x" });

    renderHook(() => usePhotoPreparation([
      { id: "photo-1", area: "face", needsMask: true },
    ]), { wrapper });

    await waitFor(() => expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "failed", reason: "permission denied for table x" })));
  });

  it("refreshes what is known even when the panel closed mid-pass", async () => {
    frameRows.mockReturnValue([]);
    maskRows.mockReturnValue([]);
    let answer: (value: unknown) => void = () => {};
    invoke.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, "invalidateQueries");

    const { unmount } = renderHook(() => usePhotoPreparation([
      { id: "photo-1", area: "face", needsMask: true },
    ]), { wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ) });

    await waitFor(() => expect(invoke).toHaveBeenCalled());
    unmount();
    answer({ data: { boxes: { faceFound: false } }, error: null });

    // Otherwise the next panel reads a cached "nothing prepared" and does it all again.
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["patient-photo-masks"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["patient-photo-frames"] });
  });

  const five = ["a", "b", "c", "d", "e"].map((id) => ({ id, area: "hand", needsMask: false }));

  it("prepares a few photographs side by side, not one after another", async () => {
    frameRows.mockReturnValue([]);
    maskRows.mockReturnValue([]);
    const answers: Array<(value: unknown) => void> = [];
    invoke.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));

    renderHook(() => usePhotoPreparation(five), { wrapper });

    // Three in flight at once, and no more: a reception computer is not asked
    // to hold ten model calls and ten canvases in the same breath.
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 50));
    expect(invoke).toHaveBeenCalledTimes(3);

    // One finishing lets the next one start.
    answers[0]?.({ data: { boxes: {} }, error: null });
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(4));
  });

  it("shows each photograph as it is finished, without waiting for the rest", async () => {
    frameRows.mockReturnValue([]);
    maskRows.mockReturnValue([]);
    const answers: Array<(value: unknown) => void> = [];
    invoke.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, "invalidateQueries");

    renderHook(() => usePhotoPreparation(five), { wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ) });

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
    expect(invalidate).not.toHaveBeenCalled();
    answers[0]?.({ data: { boxes: {} }, error: null });

    // Four are still outstanding, and the screen is refreshed anyway.
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["patient-photo-frames"] }));
    expect(invoke.mock.calls.length).toBeLessThan(5);
  });

  it("asks about each photograph once, however often the screen refreshes", async () => {
    frameRows.mockReturnValue([]);
    maskRows.mockReturnValue([]);
    invoke.mockResolvedValue({ data: { boxes: {} }, error: null });

    renderHook(() => usePhotoPreparation(five), { wrapper });

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(5));
    await new Promise((r) => setTimeout(r, 100));
    expect(invoke).toHaveBeenCalledTimes(5);
    expect(new Set(invoke.mock.calls.map((c) => (c[1] as { body: { photo_id: string } }).body.photo_id)).size).toBe(5);
  });
});
