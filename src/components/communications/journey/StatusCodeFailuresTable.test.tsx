import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import StatusCodeFailuresTable from "./StatusCodeFailuresTable";

/**
 * The failures page is where somebody decides to message 325 patients again.
 *
 * The counts on its buttons are the whole safety story: they have to say what
 * will actually happen, because the person clicking cannot see the 24-hour
 * rule, the exclusion list or the schedules already queued. Every test here is
 * about a button promising the truth.
 */

const NOW = new Date("2026-12-16T10:00:00.000Z");

// Failed 2 hours ago - still inside Meta's 24 hours.
const FRESH = "2026-12-16T08:00:00.000Z";
// Failed 5 days ago - free to go.
const STALE = "2026-12-11T08:00:00.000Z";

const LOGS = [
  {
    id: "log-stale",
    patient_id: "pat-1",
    status: "undelivered",
    delivery_status: "undelivered",
    error_code: "63049",
    error_message: "Blocked by Meta",
    sent_at: STALE,
    patient: { first_name: "Asha", last_name: "Rao", phone: "+919000000001" },
  },
  {
    id: "log-fresh",
    patient_id: "pat-2",
    status: "undelivered",
    delivery_status: "undelivered",
    error_code: "63049",
    error_message: "Blocked by Meta",
    sent_at: FRESH,
    patient: {
      first_name: "Bhavna",
      last_name: "Shet",
      phone: "+919000000002",
    },
  },
  {
    id: "log-scheduled",
    patient_id: "pat-3",
    status: "undelivered",
    delivery_status: "undelivered",
    error_code: "63049",
    error_message: "Blocked by Meta",
    sent_at: STALE,
    patient: { first_name: "Chetan", last_name: "Pai", phone: "+919000000003" },
  },
  {
    id: "log-excluded",
    patient_id: "pat-4",
    status: "undelivered",
    delivery_status: "undelivered",
    error_code: "63049",
    error_message: "Blocked by Meta",
    sent_at: STALE,
    patient: {
      first_name: "Divya",
      last_name: "Nayak",
      phone: "+919000000004",
    },
  },
  // Refused, then reached on a later send: not an unreached patient.
  {
    id: "log-recovered-fail",
    patient_id: "pat-5",
    status: "undelivered",
    delivery_status: "undelivered",
    error_code: "63049",
    error_message: "Blocked by Meta",
    sent_at: STALE,
    patient: {
      first_name: "Esha",
      last_name: "Kamath",
      phone: "+919000000005",
    },
  },
  {
    id: "log-recovered-ok",
    patient_id: "pat-5",
    status: "delivered",
    delivery_status: "delivered",
    error_code: null,
    error_message: null,
    sent_at: "2026-12-12T08:00:00.000Z",
    patient: {
      first_name: "Esha",
      last_name: "Kamath",
      phone: "+919000000005",
    },
  },
  // A different reason entirely - belongs on another tab.
  {
    id: "log-paused",
    patient_id: "pat-6",
    status: "undelivered",
    delivery_status: "undelivered",
    error_code: "63024",
    error_message: "Template paused",
    sent_at: STALE,
    patient: {
      first_name: "Farida",
      last_name: "Lobo",
      phone: "+919000000006",
    },
  },
];

type RetryFixture = {
  id: string;
  message_log_id: string;
  attempt: number;
  not_before: string;
  status: string;
  last_error_code: string | null;
  last_error: string | null;
};

const DEFAULT_RETRIES: RetryFixture[] = [
  {
    id: "retry-1",
    message_log_id: "log-scheduled",
    attempt: 1,
    not_before: "2026-12-17T04:30:00.000Z",
    status: "scheduled",
    last_error_code: null,
    last_error: null,
  },
];

/** Reassigned per test, so a case can describe its own queue. */
let RETRIES: RetryFixture[] = DEFAULT_RETRIES;

const EXCLUSIONS = [{ patient_id: "pat-4" }];

const inserted: Record<string, unknown[]> = {};
const invoked: unknown[] = [];

const dataFor = (table: string) => {
  if (table === "comms_journey_message_log") return LOGS;
  if (table === "comms_journey_retries") return RETRIES;
  if (table === "comms_journey_exclusions") return EXCLUSIONS;
  return [];
};

/** The query builder is a chain that ends in a thenable. */
const builder = (table: string) => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit", "update", "delete"])
    chain[m] = () => chain;
  chain.insert = (rows: unknown) => {
    inserted[table] = [
      ...(inserted[table] ?? []),
      ...(Array.isArray(rows) ? rows : [rows]),
    ];
    return chain;
  };
  chain.then = (resolve: (v: unknown) => void) =>
    resolve({ data: dataFor(table), error: null });
  return chain;
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => builder(table),
    auth: { getUser: async () => ({ data: { user: { id: "staff-1" } } }) },
    functions: {
      invoke: async (name: string, opts: unknown) => {
        invoked.push({ name, opts });
        return { data: { ok: true }, error: null };
      },
    },
  },
}));

const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  toast: (...args: unknown[]) => toast(...args),
}));
vi.mock("@/lib/comms/csv", () => ({ downloadCsv: vi.fn() }));

const renderTable = (tab: "63049" | "63024" = "63049") =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <StatusCodeFailuresTable journeyId="journey-1" tab={tab} />
    </QueryClientProvider>,
  );

const rowFor = async (name: string) => {
  const cell = await screen.findByText(name);
  return cell.closest("tr") as HTMLElement;
};

const selectRow = async (name: string) => {
  const row = await rowFor(name);
  fireEvent.click(within(row).getByRole("checkbox"));
};

const button = (label: RegExp) => screen.getByRole("button", { name: label });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  RETRIES = DEFAULT_RETRIES;
  for (const k of Object.keys(inserted)) delete inserted[k];
  invoked.length = 0;
  toast.mockClear();
  // Radix needs these and jsdom has neither.
  window.ResizeObserver ||= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ||= (() => {}) as never;
});

afterEach(() => vi.useRealTimers());

describe("which patients appear", () => {
  it("lists only the unresolved failures for this tab", async () => {
    renderTable();
    expect(await screen.findByText("Asha Rao")).toBeTruthy();
    expect(screen.getByText("Bhavna Shet")).toBeTruthy();
  });

  it("leaves out a patient who was reached on a later send", async () => {
    renderTable();
    await screen.findByText("Asha Rao");
    expect(screen.queryByText("Esha Kamath")).toBeNull();
  });

  it("leaves out failures that belong to another code", async () => {
    renderTable();
    await screen.findByText("Asha Rao");
    expect(screen.queryByText("Farida Lobo")).toBeNull();
  });

  it("shows that tab's own failures when asked for it", async () => {
    renderTable("63024");
    expect(await screen.findByText("Farida Lobo")).toBeTruthy();
    expect(screen.queryByText("Asha Rao")).toBeNull();
  });

  it("says how many are unresolved", async () => {
    renderTable();
    await screen.findByText("Asha Rao");
    expect(screen.getByText("4").textContent).toBe("4");
  });
});

describe("the Schedule retry count", () => {
  it("starts at nothing, because nothing is selected", async () => {
    renderTable();
    await screen.findByText("Asha Rao");
    expect(button(/Schedule retry \(0\)/)).toHaveProperty("disabled", true);
  });

  it("counts a selected patient who can be scheduled", async () => {
    renderTable();
    await selectRow("Asha Rao");
    expect(button(/Schedule retry \(1\)/)).toHaveProperty("disabled", false);
  });

  it("does not count a patient who already has a retry waiting", async () => {
    // Their row would be rejected by the one-open-schedule index, so promising
    // to schedule it would be a lie the database then refuses.
    renderTable();
    await selectRow("Chetan Pai");
    expect(button(/Schedule retry \(0\)/)).toBeTruthy();
  });

  it("does not count a patient excluded from the journey", async () => {
    renderTable();
    await selectRow("Divya Nayak");
    expect(button(/Schedule retry \(0\)/)).toBeTruthy();
  });

  it("counts only the schedulable ones in a mixed selection", async () => {
    renderTable();
    await selectRow("Asha Rao");
    await selectRow("Chetan Pai");
    await selectRow("Divya Nayak");
    expect(button(/Schedule retry \(1\)/)).toBeTruthy();
    expect(button(/Exclude from sending \(3\)/)).toBeTruthy();
  });
});

describe("what the other buttons offer", () => {
  it("offers to include only the patients actually excluded", async () => {
    renderTable();
    await selectRow("Asha Rao");
    expect(button(/Include recipients \(0\)/)).toHaveProperty("disabled", true);
    await selectRow("Divya Nayak");
    expect(button(/Include recipients \(1\)/)).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("offers to cancel only a schedule that exists", async () => {
    renderTable();
    await selectRow("Asha Rao");
    expect(
      screen.queryByRole("button", { name: /Cancel schedule/ }),
    ).toBeNull();
    await selectRow("Chetan Pai");
    expect(button(/Cancel schedule \(1\)/)).toBeTruthy();
  });

  it("marks an excluded patient in the table", async () => {
    renderTable();
    const row = await rowFor("Divya Nayak");
    expect(within(row).getByText("Excluded")).toBeTruthy();
  });

  it("shows when the next attempt is due", async () => {
    renderTable();
    const row = await rowFor("Chetan Pai");
    expect(within(row).getByText(/attempt 1\/3/)).toBeTruthy();
  });

  it("has no Next retry column where retrying cannot help", async () => {
    // 63024 is a paused template: waiting 24 hours changes nothing, so
    // offering a schedule would only invite a pointless resend.
    renderTable("63024");
    await screen.findByText("Farida Lobo");
    expect(screen.queryByText("Next retry (IST)")).toBeNull();
    expect(screen.queryByRole("button", { name: /Schedule retry/ })).toBeNull();
  });
});

describe("the 24-hour rule", () => {
  it("warns before resending to somebody who failed hours ago", async () => {
    renderTable();
    await selectRow("Bhavna Shet");
    fireEvent.click(button(/Retry selected \(1\)/));
    expect(await screen.findByText(/Retry now anyway\?/)).toBeTruthy();
    expect(invoked).toHaveLength(0);
  });

  it("does not warn when the wait is already over", async () => {
    renderTable();
    await selectRow("Asha Rao");
    fireEvent.click(button(/Retry selected \(1\)/));
    await waitFor(() => expect(invoked).toHaveLength(1));
    expect(screen.queryByText(/Retry now anyway\?/)).toBeNull();
  });

  it("sends through the journey actions function when it does go", async () => {
    renderTable();
    await selectRow("Asha Rao");
    fireEvent.click(button(/Retry selected \(1\)/));
    await waitFor(() => expect(invoked).toHaveLength(1));
    expect(invoked[0]).toMatchObject({
      name: "comms-journey-actions",
      opts: {
        body: {
          action: "retry-message",
          journey_id: "journey-1",
          message_log_id: "log-stale",
        },
      },
    });
  });
});

describe("scheduling", () => {
  it("never writes a send time inside Meta's 24 hours", async () => {
    renderTable();
    await selectRow("Asha Rao");
    fireEvent.click(button(/Schedule retry \(1\)/));
    fireEvent.click(await screen.findByRole("button", { name: /^Schedule$/ }));

    await waitFor(() =>
      expect(inserted.comms_journey_retries ?? []).toHaveLength(1),
    );
    const row = (
      inserted.comms_journey_retries as Record<string, unknown>[]
    )[0];
    expect(row.message_log_id).toBe("log-stale");
    expect(row.status).toBe("scheduled");
    expect(row.attempt).toBe(1);
    expect(new Date(row.not_before as string).getTime()).toBeGreaterThanOrEqual(
      NOW.getTime(),
    );
  });

  it("holds a fresh failure until its own 24 hours are up", async () => {
    renderTable();
    await selectRow("Bhavna Shet");
    fireEvent.click(button(/Schedule retry \(1\)/));
    fireEvent.click(await screen.findByRole("button", { name: /^Schedule$/ }));

    await waitFor(() =>
      expect(inserted.comms_journey_retries ?? []).toHaveLength(1),
    );
    const row = (
      inserted.comms_journey_retries as Record<string, unknown>[]
    )[0];
    const due = new Date(row.not_before as string).getTime();
    expect(due).toBe(new Date(FRESH).getTime() + 24 * 3600_000);
  });
});

describe("the Retry status column", () => {
  it("says Scheduled when a retry is waiting, instead of sitting empty", async () => {
    // It used to show the in-page send state only, so it was blank unless
    // somebody was watching a manual run - which read as "nothing is
    // happening" with hundreds of retries queued.
    renderTable();
    const row = await rowFor("Chetan Pai");
    expect(within(row).getByText("Scheduled")).toBeTruthy();
  });

  it("says Resent once an attempt has gone out", async () => {
    RETRIES = [{ ...DEFAULT_RETRIES[0], status: "sent" }];
    renderTable();
    const row = await rowFor("Chetan Pai");
    expect(within(row).getByText("Resent")).toBeTruthy();
  });

  it("says Failed, and explains on hover whether it will try again", async () => {
    RETRIES = [
      { ...DEFAULT_RETRIES[0], status: "failed", last_error: "Blocked again" },
    ];
    renderTable();
    const row = await rowFor("Chetan Pai");
    const title = within(row)
      .getByText("Failed")
      .closest("[title]")
      ?.getAttribute("title");
    expect(title).toContain("Attempt 1 failed");
    expect(title).toContain("Blocked again");
  });

  it("says it gave up once the ladder is spent", async () => {
    RETRIES = [
      { ...DEFAULT_RETRIES[0], status: "failed", attempt: 3, last_error: null },
    ];
    renderTable();
    const row = await rowFor("Chetan Pai");
    const title = within(row)
      .getByText("Failed")
      .closest("[title]")
      ?.getAttribute("title");
    expect(title).toBe("Gave up after 3 attempts");
  });

  it("still shows a live send in progress over the stored state", async () => {
    renderTable();
    await selectRow("Asha Rao");
    fireEvent.click(button(/Retry selected \(1\)/));
    await waitFor(() => expect(invoked).toHaveLength(1));
    const row = await rowFor("Asha Rao");
    expect(within(row).getByText("Sent")).toBeTruthy();
  });

  it("stays blank for a patient with no retry at all", async () => {
    renderTable();
    const row = await rowFor("Asha Rao");
    const cell = row.querySelector('[data-label="Retry status"]');
    expect(cell?.textContent?.trim()).toBe("—");
  });

  it("does not repeat the outcome in the Next retry column", async () => {
    RETRIES = [{ ...DEFAULT_RETRIES[0], status: "sent" }];
    renderTable();
    const row = await rowFor("Chetan Pai");
    expect(within(row).getByText("Resent")).toBeTruthy();
    expect(
      row.querySelector('[data-label="Next retry (IST)"]')?.textContent?.trim(),
    ).toBe("—");
  });
});

describe("when the sender has stopped", () => {
  const overdue = (over: Partial<RetryFixture> = {}): RetryFixture => ({
    ...DEFAULT_RETRIES[0],
    not_before: "2026-12-16T08:00:00.000Z", // two hours before NOW
    ...over,
  });

  it("says so when a retry came due and never went", async () => {
    // The real failure: 307 rows sat at "scheduled" for two days because the
    // journey sender was returning 500 on every cron pass, and the page looked
    // exactly as it does when retries are merely waiting their turn.
    RETRIES = [overdue()];
    renderTable();
    expect(await screen.findByText(/came due and/)).toBeTruthy();
  });

  it("counts how many are stuck", async () => {
    RETRIES = [
      overdue(),
      overdue({ id: "retry-2", message_log_id: "log-fresh" }),
    ];
    renderTable();
    expect(
      await screen.findByText(/2 scheduled retries came due/),
    ).toBeTruthy();
  });

  it("stays quiet while a retry is still inside its own wait", async () => {
    RETRIES = [DEFAULT_RETRIES[0]]; // due tomorrow
    renderTable();
    await screen.findByText("Asha Rao");
    expect(screen.queryByText(/came due and/)).toBeNull();
  });

  it("stays quiet once anything has actually been attempted", async () => {
    // One sent row proves the sender is alive, so the rest are queued behind
    // it rather than stranded - warning there would be crying wolf.
    RETRIES = [
      overdue(),
      overdue({ id: "retry-2", message_log_id: "log-fresh", status: "sent" }),
    ];
    renderTable();
    await screen.findByText("Asha Rao");
    expect(screen.queryByText(/came due and/)).toBeNull();
  });

  it("stays quiet when there are no retries at all", async () => {
    RETRIES = [];
    renderTable();
    await screen.findByText("Asha Rao");
    expect(screen.queryByText(/came due and/)).toBeNull();
  });
});
