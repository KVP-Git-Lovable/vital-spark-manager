// @ts-nocheck -- typechecking paused for this test during the TanStack Start upgrade
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { format } from "date-fns";
import { MyDayStatus } from "./MyDayStatus";

/**
 * The clock the component will use, whatever zone the runner is in.
 *
 * vitest.config.ts does NOT pin TZ, despite comments elsewhere in the suite
 * saying it does, so a hard-coded "9:00 AM" passes on a laptop in Mangaluru
 * and fails in CI. Formatting the same instant the same way keeps this test
 * about what the panel renders rather than about where it runs.
 */
const asClock = (iso: string) => format(new Date(iso), "h:mm a");
const IN = "2026-11-03T09:00:00+05:30";
const OUT = "2026-11-03T18:30:00+05:30";

/**
 * The day control, now in the header rather than across the dashboard.
 *
 * These are the MyDayCard tests, carried over: the card was removed to give
 * the dashboard its space back, and everything it promised still has to hold
 * somewhere. What changed is only where you look - the state is on the face
 * of the trigger, and the rest is one tap away - so each test opens the
 * popover where the card showed it outright.
 *
 * The disabled state is still the part that matters most. Offering "Start My
 * Day" to somebody already working, or "End My Day" to somebody who never
 * started, sends them to a page where the button they wanted is dead.
 */
const dayState = (over: Record<string, unknown> = {}) => ({
  record: null as unknown,
  phase: "not_started",
  buttons: { start: { label: "Start My Day", disabled: false }, end: { label: "End My Day", disabled: true } },
  staffId: "s1",
  config: { require_selfie: true, capture_location: true, face_match_threshold: 75, face_max_attempts: 3 },
  weekOffs: [],
  holidays: [],
  closedToday: "",
  hours: null,
  elapsed: () => null,
  refetch: vi.fn(),
  ...over,
});

let state = dayState();

/**
 * Link is stubbed as a plain anchor rather than wrapping this in a router.
 *
 * The shim no longer exports MemoryRouter - that is what the old MyDayCard
 * test wrapped itself in, and why all ten of its cases had been failing since
 * the TanStack upgrade without anyone noticing. The assertions below are
 * about this component, not about routing: that the live control is an
 * anchor pointing at /attendance and the spent one is a disabled button. A
 * stub anchor holds both honestly.
 */
vi.mock("@/lib/router-compat", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>{children}</a>
  ),
}));

vi.mock("@/hooks/useMyAttendanceToday", () => ({ useMyAttendanceToday: () => state }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ staffProfile: { id: "s1", firstName: "Asha" } }) }));

const draw = () => render(<MyDayStatus />);
/** Open the popover; the card showed all of this without a tap. */
const openPanel = () => {
  const r = draw();
  fireEvent.click(screen.getByTestId("my-day-trigger"));
  return r;
};

beforeEach(() => {
  state = dayState();
});

describe("MyDayStatus - the trigger in the header", () => {
  it("says the day has not started, without being opened", () => {
    // The whole point of keeping it in the header: "am I clocked in?" is
    // answered at a glance, on every page, with no tap.
    draw();
    expect(screen.getByTestId("my-day-trigger")).toHaveAttribute("aria-label", "Your day hasn't started");
    expect(screen.getByText("Start day")).toBeInTheDocument();
  });

  it("shows the running total on its face while the day is open", () => {
    state = dayState({ phase: "running", elapsed: () => "3h 42m" });
    draw();
    expect(screen.getByTestId("my-day-trigger")).toHaveAttribute("aria-label", "Working, 3h 42m");
    expect(screen.getByText("3h 42m")).toBeInTheDocument();
  });

  it("takes up one control, not a strip across the page", () => {
    // What the clinic actually asked for. If this ever renders the old card's
    // headline on the page itself, the space has been taken back again.
    draw();
    expect(screen.queryByText(/Your day hasn't started/)).toBeNull();
  });

  it("renders NOTHING for an account with no staff record", async () => {
    // A patient-portal login, or a staff row that was never linked. A dead
    // control in the header of every page would be worse than none.
    vi.resetModules();
    vi.doMock("@/hooks/useAuth", () => ({ useAuth: () => ({ staffProfile: null }) }));
    const { MyDayStatus: Header } = await import("./MyDayStatus");
    const { container } = render(<Header />);
    expect(container).toBeEmptyDOMElement();
    vi.doUnmock("@/hooks/useAuth");
  });
});

describe("MyDayStatus - the panel behind it", () => {
  it("offers only Start before the day begins", () => {
    openPanel();
    expect(screen.getByTestId("dash-start-my-day")).toBeEnabled();
    expect(screen.getByTestId("dash-end-my-day")).toBeDisabled();
  });

  it("OPENS the attendance page rather than marking the day here", () => {
    // The clinic asked for the redirect. The live button has to be an
    // anchor, not a button that does the work in place.
    openPanel();
    const start = screen.getByTestId("dash-start-my-day");
    expect(start.tagName).toBe("A");
    expect(start).toHaveAttribute("href", "/attendance");
  });

  it("mounts no camera in the header", () => {
    // The selfie, the face match and the retry count belong to /attendance.
    // A second CameraDialog here would now be on EVERY page.
    const { container } = openPanel();
    expect(container.querySelector("video")).toBeNull();
    expect(document.querySelector("video")).toBeNull();
  });

  it("does not link the spent button anywhere", () => {
    // A disabled anchor is not a thing - it would still navigate.
    state = dayState({
      phase: "running",
      buttons: { start: { label: "Day Started", disabled: true }, end: { label: "End My Day", disabled: false } },
    });
    openPanel();
    const spent = screen.getByTestId("dash-start-my-day");
    expect(spent.tagName).toBe("BUTTON");
    expect(spent).toBeDisabled();
    expect(spent).not.toHaveAttribute("href");
  });

  it("still names what already happened on the spent button", () => {
    state = dayState({
      phase: "running",
      buttons: { start: { label: "Day Started", disabled: true }, end: { label: "End My Day", disabled: false } },
    });
    openPanel();
    expect(screen.getByText("Day Started")).toBeInTheDocument();
  });

  it("shows today's hours", () => {
    state = dayState({ phase: "running", hours: 3.5 });
    openPanel();
    expect(screen.getByText("3h 30m")).toBeInTheDocument();
  });

  it("shows the running total and offers only End once working", () => {
    state = dayState({
      phase: "running",
      record: { check_in_time: IN },
      buttons: { start: { label: "Day Started", disabled: true }, end: { label: "End My Day", disabled: false } },
      elapsed: () => "3h 42m",
    });
    openPanel();
    expect(screen.getByTestId("dash-start-my-day")).toBeDisabled();
    expect(screen.getByTestId("dash-end-my-day")).toBeEnabled();
    expect(screen.getByText(asClock(IN))).toBeInTheDocument();
  });

  it("drops both buttons once the day is complete, and shows both times", () => {
    state = dayState({
      phase: "complete",
      record: { check_in_time: IN, check_out_time: OUT },
      buttons: { start: { label: "Day Ended", disabled: true }, end: { label: "Day Ended", disabled: true } },
      elapsed: () => "9h 30m",
    });
    openPanel();
    // Not merely disabled - absent. The panel already says the day is
    // complete, so two dead buttons both reading "Day Ended" are noise.
    expect(screen.queryByTestId("dash-start-my-day")).toBeNull();
    expect(screen.queryByTestId("dash-end-my-day")).toBeNull();
    expect(screen.getByText(asClock(IN))).toBeInTheDocument();
    expect(screen.getByText(asClock(OUT))).toBeInTheDocument();
  });

  it("names a week off but still lets the day be recorded", () => {
    // Labelling, not blocking: a doctor coming in on a Sunday for one
    // procedure still has to clock in.
    state = dayState({ closedToday: "Week off" });
    openPanel();
    expect(screen.getByText(/Week off — you can still record it/)).toBeInTheDocument();
    expect(screen.getByTestId("dash-start-my-day")).toBeEnabled();
  });

  it("closes itself on the way to the attendance page", () => {
    // Left open, it would still be hanging over /attendance when they arrive.
    openPanel();
    fireEvent.click(screen.getByTestId("dash-start-my-day"));
    expect(screen.queryByTestId("dash-start-my-day")).toBeNull();
  });
});
