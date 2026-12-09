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
});
