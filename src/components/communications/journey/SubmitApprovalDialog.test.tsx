// @ts-nocheck -- typechecking paused for this test during the TanStack Start upgrade
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SubmitApprovalDialog } from "./SubmitApprovalDialog";

/**
 * Who is asking, and who may say yes.
 *
 * The clinic asked for the creator's name on this dialog, having looked for
 * it in the Approver list and not found it. It is not there for a reason:
 * nobody approves their own journey while somebody else could, and the edge
 * function refuses it as well ("Choose someone other than yourself to
 * approve"), so a dropdown that offered it would only produce a rejected
 * submit. Naming the creator says the same thing the other way round.
 *
 * Both halves are pinned here - the name appearing, and the self-exclusion -
 * because removing the second to "fix" the first would hand one admin the
 * power to send a marketing campaign to every patient unreviewed.
 */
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

  it("keeps the creator out of the approver list while others can approve", () => {
    // The whole point. The edge function rejects a self-approval anyway, so
    // offering it here would only produce a failed submit.
    draw();
    expect(screen.queryByText(/Suyog Hegde · Admin/)).toBeNull();
  });

  it("offers the creator only when there is nobody else to ask", () => {
    approvers = [STAFF[0]];
    draw();
    expect(screen.getByText(/no other admin or manager/i)).toBeInTheDocument();
    approvers = STAFF;
  });
});
