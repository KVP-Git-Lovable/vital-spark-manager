import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WhatsAppDeliveryLog } from "./WhatsAppDeliveryLog";

/**
 * A delivery row is one message in a conversation.
 *
 * The clinic asked for these rows to be clickable: they were reading a list
 * of messages on a patient's record with no way through to what was actually
 * said. Clicking now opens that number's thread on /whatsapp-log, which owns
 * threads, unread marks and the 24-hour reply window - this card never sends
 * anything, wherever it happens to be embedded.
 *
 * The patient link inside the row has to keep going to the patient, which is
 * the one thing a whole-row click is likely to break.
 */
const navigate = vi.fn();
vi.mock("@/lib/router-compat", () => ({
  useNavigate: () => navigate,
  Link: ({ to, children, onClick, ...rest }: Record<string, unknown>) => (
    <a href={to as string} onClick={onClick as never} {...rest}>
      {children as never}
    </a>
  ),
}));

const ROWS = [
  {
    message_sid: "SM1",
    patient_id: "pat-1",
    phone: "+919686610312",
    status: "read",
    error_code: null,
    error_message: null,
    sent_at: "2026-12-12T10:31:00Z",
    patients: { first_name: "Asha", last_name: "Rao" },
  },
  {
    message_sid: "SM2",
    patient_id: null,
    phone: null,
    status: "failed",
    error_code: 63049,
    error_message: null,
    sent_at: "2026-12-11T09:00:00Z",
    patients: null,
  },
];

/** The query builder is a chain that ends in a thenable. */
const builder = () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"])
    chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => void) =>
    resolve({ data: ROWS, error: null });
  return chain;
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => builder(), functions: { invoke: vi.fn() } },
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

const draw = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <WhatsAppDeliveryLog patientId="pat-1" />
    </QueryClientProvider>,
  );

const rows = async () => {
  draw();
  await waitFor(() =>
    expect(screen.getAllByTestId("whatsapp-delivery-row").length).toBe(2),
  );
  return screen.getAllByTestId("whatsapp-delivery-row");
};

beforeEach(() => navigate.mockClear());

describe("WhatsAppDeliveryLog rows", () => {
  it("opens that number's conversation when the row is clicked", async () => {
    const [first] = await rows();
    fireEvent.click(first);
    expect(navigate).toHaveBeenCalledWith(
      "/whatsapp-log?phone=%2B919686610312",
    );
  });

  it("escapes the number, because a phone starts with a plus", async () => {
    // A bare + in a query string reads as a space, so the thread would be
    // looked up under " 919686610312" and never found.
    const [first] = await rows();
    fireEvent.click(first);
    expect(navigate.mock.calls[0][0]).toContain("%2B");
    expect(navigate.mock.calls[0][0]).not.toContain("+9196");
  });

  it("opens the thread from the keyboard too", async () => {
    const [first] = await rows();
    fireEvent.keyDown(first, { key: "Enter" });
    expect(navigate).toHaveBeenCalledWith(
      "/whatsapp-log?phone=%2B919686610312",
    );
  });

  it("goes nowhere when the row has no number to open", async () => {
    const [, second] = await rows();
    fireEvent.click(second);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("does not offer a row with no number as clickable", async () => {
    const [first, second] = await rows();
    expect(first.className).toContain("cursor-pointer");
    expect(second.className ?? "").not.toContain("cursor-pointer");
    expect(second.getAttribute("tabindex")).toBeNull();
  });

  it("still goes to the patient when the patient's name is clicked", async () => {
    // The row click must not swallow the link inside it. This is the thing a
    // whole-row handler breaks, and it would send somebody looking for a
    // record into a chat instead.
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <WhatsAppDeliveryLog />
      </QueryClientProvider>,
    );
    const link = await screen.findByText("Asha Rao");
    expect(link.closest("a")).toHaveAttribute("href", "/patients/pat-1");
    fireEvent.click(link);
    expect(navigate).not.toHaveBeenCalled();
  });
});
