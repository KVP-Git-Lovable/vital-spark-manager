import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ActivateJourneyDialog } from "./ActivateJourneyDialog";
import type { Journey } from "@/lib/comms/journeys";

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/comms/journeys", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  invokeJourneyActions: invokeMock,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= RO;
(Element.prototype as { scrollIntoView?: () => void }).scrollIntoView ??= () => {};

const journey = {
  id: "j1",
  name: "Birthday_december",
  canvas_data: { nodes: [], edges: [] },
  audience_config: null,
  schedule: null,
} as unknown as Journey;

function draw() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ActivateJourneyDialog journey={journey} onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
}

describe("ActivateJourneyDialog", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation(({ action }: { action: string }) => Promise.resolve(
      action === "audience-preview" ? { total: 2, without_phone: 0 } : { ok: true, enrolled: 2, runner_started: true },
    ));
  });

  it("allows immediate activation without a journey schedule or scheduler warning", async () => {
    draw();
    await screen.findByText("2 patients will be enrolled");
    expect(screen.getByRole("button", { name: "Activate" })).toBeEnabled();
    expect(screen.queryByText(/Scheduled sending is not switched on/)).not.toBeInTheDocument();
    expect(screen.getByText(/starts sending real WhatsApp messages right away/)).toBeInTheDocument();
  });

  it("asks the activation action to start sending to the journey audience", async () => {
    draw();
    await screen.findByText("2 patients will be enrolled");
    fireEvent.click(screen.getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith({ action: "activate", journey_id: "j1" }));
  });
});
