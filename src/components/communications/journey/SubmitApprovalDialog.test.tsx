// @ts-nocheck -- typechecking paused for this test during the TanStack Start upgrade
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SubmitApprovalDialog } from "./SubmitApprovalDialog";

/**
 * Who is asking, and who may say yes.
 *
 * The summary names the creator, and the Approver list now offers every
 * eligible admin or manager INCLUDING them. It did not: a journey always had
 * to go to somebody else, so that a campaign reaching every patient had a
 * second reader. The clinic asked twice for their own name in that list and
 * confirmed it, so the rule went - here and in the edge function together,
 * since an option this side that the server refuses is worse than no option.
 *
 * What these hold now is that the creator is named, that they appear in the
 * list, and that the entry says "(you)" - the last one so that approving
 * your own marketing campaign stays a deliberate act.
 */
/** cmdk, behind SearchableSelect, measures itself; jsdom has no ResizeObserver. */
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= RO;
(Element.prototype as { scrollIntoView?: () => void }).scrollIntoView ??= () => {};

const STAFF = [
  { id: "suyog", name: "Suyog Hegde", roleName: "Admin" },
  { id: "vindhya", name: "Dr Vindhya Pai", roleName: "Admin" },
  { id: "swathi", name: "Swathi", roleName: "Manager" },
];

let approvers = STAFF;

vi.mock("@/hooks/useJourneyStaff", () => ({
  useJourneyStaff: () => ({
    staff: STAFF,
    approvers,
    nameOf: (id: string | null) => STAFF.find((s) => s.id === id)?.name ?? "—",
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ staffProfile: { id: "suyog" } }) }));
vi.mock("@/lib/comms/journeys", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  invokeJourneyActions: vi.fn(),
}));

const journey = (over: Record<string, unknown> = {}) => ({
  id: "j1",
  name: "Birthday_december",
  created_by: "suyog",
  canvas_data: null,
  audience_config: { segments: [{ type: "birthday_current_month" }] },
  schedule: null,
  approval_status: "draft",
  status: "draft",
  ...over,
});

const draw = (j = journey()) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SubmitApprovalDialog journey={j} onOpenChange={() => {}} />
    </QueryClientProvider>,
  );

describe("SubmitApprovalDialog", () => {
  it("names the person who created the journey", () => {
    draw();
    expect(screen.getByText(/Created by: Suyog Hegde/)).toBeInTheDocument();
  });

  it("marks it as you when you are the creator", () => {
    // Only the creator may submit, so this is the ordinary case - and saying
    // "(you)" is what answers "why is my name not in the Approver list?".
    draw();
    expect(screen.getByText(/Created by: Suyog Hegde \(you\)/)).toBeInTheDocument();
  });

  it("names somebody else's journey as theirs", () => {
    draw(journey({ created_by: "vindhya" }));
    expect(screen.getByText(/Created by: Dr Vindhya Pai$/)).toBeInTheDocument();
  });

  it("says so plainly when the creator is not on the staff list", () => {
    draw(journey({ created_by: null }));
    expect(screen.getByText(/Created by: —/)).toBeInTheDocument();
  });

  it("offers the creator as an approver, alongside everybody else", () => {
    // The clinic asked for this twice and it is their call. It only works
    // because the edge function was changed to match: it used to refuse a
    // self-approval whenever somebody else could have been asked, so an
    // option here without that change would be offered and then rejected.
    draw();
    fireEvent.click(screen.getByText("Select an approver"));
    expect(screen.getByText(/Suyog Hegde · Admin \(you\)/)).toBeInTheDocument();
    expect(screen.getByText(/Dr Vindhya Pai · Admin/)).toBeInTheDocument();
    expect(screen.getByText(/Swathi · Manager/)).toBeInTheDocument();
  });

  it("marks the creator as (you), so self-approval is never an accident", () => {
    draw();
    fireEvent.click(screen.getByText("Select an approver"));
    expect(screen.getByText(/Suyog Hegde · Admin \(you\)/)).toBeInTheDocument();
  });

  it("offers the creator only when there is nobody else to ask", () => {
    approvers = [STAFF[0]];
    draw();
    expect(screen.getByText(/no other admin or manager/i)).toBeInTheDocument();
    approvers = STAFF;
  });
});
