/**
 * The people a journey could not reach, and the tools to do something about it.
 *
 * Until now this page could only list them. For the birthday campaign that
 * meant watching 325 patients sit there with no way to send again.
 *
 * The one rule the whole screen is built around: Meta refuses a resend inside
 * 24 hours of its refusal, and trying anyway can extend the block by another
 * day. So "Schedule retry" is the main action and "Retry selected" asks for
 * confirmation whenever anything selected is still inside that window.
 */
import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Download,
  Loader2,
  RotateCw,
  Undo2,
  XCircle,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { formatIst } from "@/lib/istTime";
import { downloadCsv } from "@/lib/comms/csv";
import { describeTwilioError } from "@/lib/comms/twilioErrors";
import {
  MAX_RETRY_ATTEMPTS,
  SCHEDULABLE_CODES,
  inCooldown,
} from "@/lib/comms/journeyRetry";
import {
  type FailureLog,
  isRateLimited,
  plannedSchedule,
  unresolvedFailures,
} from "@/lib/comms/failureRows";

export type FailureTab = "rate" | "63049" | "63024" | "63032";

interface PatientRef {
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
}

interface LogRow extends FailureLog {
  patient: PatientRef | null;
}

interface RetryRow {
  id: string;
  message_log_id: string;
  attempt: number;
  not_before: string;
  status: string;
  last_error_code: string | null;
  last_error: string | null;
}

type SendState = "queued" | "sending" | "sent" | "failed";

/** Gap between immediate resends, so a manual batch does not become the next burst. */
const RESEND_GAP_MS = 12_000;
const DEFAULT_WINDOW_HOURS = 4;

const patientName = (row: LogRow) =>
  row.patient
    ? `${row.patient.first_name ?? ""} ${row.patient.last_name ?? ""}`.trim() ||
      "—"
    : "—";

export default function StatusCodeFailuresTable({
  journeyId,
  tab,
}: {
  journeyId: string;
  tab: FailureTab;
}) {
  const queryClient = useQueryClient();
  const schedulable = SCHEDULABLE_CODES.has(tab);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sendStates, setSendStates] = useState<
    Record<string, { state: SendState; error?: string }>
  >({});
  const [isResending, setIsResending] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [windowHours, setWindowHours] = useState(DEFAULT_WINDOW_HOURS);
  const [earlyConfirmOpen, setEarlyConfirmOpen] = useState(false);

  const {
    data: logs = [],
    isLoading,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ["comms-journey-failures", journeyId],
    enabled: !!journeyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("comms_journey_message_log")
        .select(
          "id, patient_id, status, delivery_status, error_code, error_message, sent_at, patient:patients(first_name, last_name, phone)",
        )
        .eq("journey_id", journeyId)
        .order("sent_at", { ascending: false })
        .limit(5000);
      if (error) throw error;
      return (data || []) as unknown as LogRow[];
    },
  });

  // One open schedule per message is a database constraint, so first-wins here
  // matches what the table can actually hold.
  const { data: retries = {} } = useQuery({
    queryKey: ["comms-journey-retries", journeyId],
    enabled: !!journeyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("comms_journey_retries" as never)
        .select(
          "id, message_log_id, attempt, not_before, status, last_error_code, last_error",
        )
        .eq("journey_id", journeyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const byLog: Record<string, RetryRow> = {};
      for (const row of (data || []) as unknown as RetryRow[])
        if (!byLog[row.message_log_id]) byLog[row.message_log_id] = row;
      return byLog;
    },
  });

  const { data: excluded = new Set<string>() } = useQuery({
    queryKey: ["comms-journey-exclusions", journeyId],
    enabled: !!journeyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("comms_journey_exclusions" as never)
        .select("patient_id")
        .eq("journey_id", journeyId);
      if (error) throw error;
      return new Set(
        ((data || []) as unknown as { patient_id: string }[]).map(
          (r) => r.patient_id,
        ),
      );
    },
  });

  const rows = useMemo(() => {
    const unresolved = unresolvedFailures(logs) as LogRow[];
    const matches = (row: LogRow) =>
      tab === "rate" ? isRateLimited(row) : row.error_code === tab;
    return unresolved
      .filter(matches)
      .sort(
        (a, b) =>
          new Date(b.sent_at ?? 0).getTime() -
          new Date(a.sent_at ?? 0).getTime(),
      );
  }, [logs, tab]);

  // Both read live query data, so they are memoised on it: a stale closure here
  // would mean a button counting rows that no longer match what it would do.
  const isExcluded = useCallback(
    (row: LogRow) => !!row.patient_id && excluded.has(row.patient_id),
    [excluded],
  );
  const openSchedule = useCallback(
    (row: LogRow) =>
      retries[row.id]?.status === "scheduled" ? retries[row.id] : null,
    [retries],
  );

  const chosen = useMemo(
    () => rows.filter((r) => selected.has(r.id)),
    [rows, selected],
  );
  const chosenExcluded = useMemo(
    () => chosen.filter(isExcluded),
    [chosen, isExcluded],
  );
  const chosenScheduled = useMemo(
    () => chosen.map(openSchedule).filter(Boolean) as RetryRow[],
    [chosen, openSchedule],
  );
  // Already-scheduled rows are left out rather than rejected by the unique
  // index, so the button count says what will actually happen.
  const toSchedule = useMemo(
    () => chosen.filter((r) => !isExcluded(r) && !openSchedule(r)),
    [chosen, isExcluded, openSchedule],
  );
  const waitingCount = useMemo(
    () => chosen.filter((r) => inCooldown(r.sent_at)).length,
    [chosen],
  );
  const scheduledTotal = useMemo(
    () => rows.filter((r) => openSchedule(r)).length,
    [rows, openSchedule],
  );

  /**
   * Retries that came due and never went.
   *
   * The sender was dead for two days while this page showed 307 rows sitting
   * patiently at "scheduled", because a schedule that is never drained looks
   * exactly like a schedule that is merely waiting. Only raised when NOTHING
   * has been attempted - once any retry has been sent or failed, the sender is
   * alive and the rest are simply queued behind it.
   */
  const stalled = useMemo(() => {
    const all = Object.values(retries);
    if (all.some((r) => r.status !== "scheduled")) return 0;
    const cutoff = Date.now() - 30 * 60_000;
    return all.filter(
      (r) =>
        r.status === "scheduled" && new Date(r.not_before).getTime() < cutoff,
    ).length;
  }, [retries]);

  const preview = useMemo(() => {
    if (toSchedule.length === 0) return null;
    const plans = plannedSchedule(toSchedule, windowHours * 3_600_000);
    return {
      first: plans[0].notBefore,
      last: plans[plans.length - 1].notBefore,
      waiting: toSchedule.filter((r) => inCooldown(r.sent_at)).length,
    };
  }, [toSchedule, windowHours]);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someSelected = rows.some((r) => selected.has(r.id));
  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)));
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const refreshAll = () => {
    queryClient.invalidateQueries({
      queryKey: ["comms-journey-retries", journeyId],
    });
    queryClient.invalidateQueries({
      queryKey: ["comms-journey-exclusions", journeyId],
    });
  };

  const scheduleRetries = useMutation({
    mutationFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      const plans = plannedSchedule(toSchedule, windowHours * 3_600_000);
      const inserts = plans.map(({ log, notBefore }) => ({
        journey_id: journeyId,
        message_log_id: log.id,
        patient_id: log.patient_id,
        error_code: tab,
        attempt: 1,
        not_before: notBefore.toISOString(),
        status: "scheduled",
        created_by: auth?.user?.id ?? null,
      }));
      const { error } = await supabase
        .from("comms_journey_retries" as never)
        .insert(inserts as never);
      if (error) throw error;
      return inserts;
    },
    onSuccess: (inserts) => {
      setScheduleOpen(false);
      setSelected(new Set());
      toast({
        title: `${inserts.length} retr${inserts.length === 1 ? "y" : "ies"} scheduled`,
        description: `First at ${formatIst(inserts[0].not_before)}, last by ${formatIst(inserts[inserts.length - 1].not_before)}. Up to ${MAX_RETRY_ATTEMPTS} attempts, 24h then 48h then 72h apart.`,
      });
      refreshAll();
    },
    onError: (error: { code?: string; message?: string }) => {
      refreshAll();
      toast({
        variant: "destructive",
        title: "Could not schedule",
        description:
          error.code === "23505"
            ? "Some of these already had a retry waiting. The list has been refreshed - please check and try again."
            : (error.message ?? "Unknown error"),
      });
    },
  });

  const cancelSchedules = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("comms_journey_retries" as never)
        .update({
          status: "cancelled",
          last_error: "Cancelled from the failures page",
          updated_at: new Date().toISOString(),
        } as never)
        .in(
          "id",
          chosenScheduled.map((s) => s.id),
        );
      if (error) throw error;
    },
    onSuccess: () => {
      toast({
        title: `${chosenScheduled.length} scheduled retr${chosenScheduled.length === 1 ? "y" : "ies"} cancelled`,
      });
      setSelected(new Set());
      refreshAll();
    },
    onError: (e: { message?: string }) =>
      toast({
        variant: "destructive",
        title: "Could not cancel",
        description: e.message ?? "Unknown error",
      }),
  });

  const excludeChosen = useMutation({
    mutationFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      const inserts = chosen
        .filter((r) => r.patient_id && !isExcluded(r))
        .map((r) => ({
          journey_id: journeyId,
          patient_id: r.patient_id,
          error_code: r.error_code ?? null,
          reason: `Excluded from the ${tab === "rate" ? "rate-limited" : tab} failures list`,
          excluded_by: auth?.user?.id ?? null,
        }));
      if (inserts.length === 0)
        throw new Error(
          "Nothing to exclude - these are already excluded, or have no patient record.",
        );
      const { error } = await supabase
        .from("comms_journey_exclusions" as never)
        .insert(inserts as never);
      if (error) throw error;
      return inserts.length;
    },
    onSuccess: (count) => {
      toast({
        title: "Excluded from sending",
        description: `${count} patient${count === 1 ? "" : "s"} will not be messaged again by this journey.`,
      });
      setSelected(new Set());
      refreshAll();
    },
    onError: (e: { message?: string }) =>
      toast({
        variant: "destructive",
        title: "Could not exclude",
        description: e.message ?? "Unknown error",
      }),
  });

  const includeChosen = useMutation({
    mutationFn: async () => {
      const ids = chosenExcluded
        .map((r) => r.patient_id)
        .filter(Boolean) as string[];
      if (ids.length === 0)
        throw new Error("None of the selected patients are excluded.");
      const { error } = await supabase
        .from("comms_journey_exclusions" as never)
        .delete()
        .eq("journey_id", journeyId)
        .in("patient_id", ids);
      if (error) throw error;
      return ids.length;
    },
    onSuccess: (count) => {
      toast({
        title: "Included again",
        description: `${count} patient${count === 1 ? "" : "s"} can receive this journey's messages again.`,
      });
      refreshAll();
    },
    onError: (e: { message?: string }) =>
      toast({
        variant: "destructive",
        title: "Could not include",
        description: e.message ?? "Unknown error",
      }),
  });

  async function resendNow() {
    const sendable = chosen.filter((r) => !isExcluded(r));
    const blocked = chosen.filter(isExcluded);
    if (blocked.length > 0) {
      setSendStates((s) => ({
        ...s,
        ...Object.fromEntries(
          blocked.map((r) => [
            r.id,
            { state: "failed" as const, error: "Excluded from this journey" },
          ]),
        ),
      }));
    }
    if (sendable.length === 0) {
      toast({
        variant: "destructive",
        title: "Everything selected is excluded",
        description: "Use “Include recipients” first.",
      });
      return;
    }

    setIsResending(true);
    setSendStates((s) => ({
      ...s,
      ...Object.fromEntries(
        sendable.map((r) => [r.id, { state: "queued" as const }]),
      ),
    }));

    let sent = 0;
    let failed = 0;
    for (let i = 0; i < sendable.length; i++) {
      const row = sendable[i];
      setSendStates((s) => ({ ...s, [row.id]: { state: "sending" } }));
      try {
        const { data, error } = await supabase.functions.invoke(
          "comms-journey-actions",
          {
            body: {
              action: "retry-message",
              journey_id: journeyId,
              message_log_id: row.id,
            },
          },
        );
        if (error) throw new Error(error.message);
        if (data?.ok) {
          setSendStates((s) => ({ ...s, [row.id]: { state: "sent" } }));
          sent++;
        } else {
          setSendStates((s) => ({
            ...s,
            [row.id]: { state: "failed", error: data?.error || "Not accepted" },
          }));
          failed++;
        }
      } catch (e) {
        setSendStates((s) => ({
          ...s,
          [row.id]: {
            state: "failed",
            error: e instanceof Error ? e.message : "Failed",
          },
        }));
        failed++;
      }
      if (i < sendable.length - 1) {
        const until = Date.now() + RESEND_GAP_MS;
        while (Date.now() < until) {
          setCountdown(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
          await new Promise((r) => setTimeout(r, 1000));
        }
        setCountdown(null);
      }
    }

    setIsResending(false);
    setCountdown(null);
    toast({
      title: "Resend finished",
      description: `${sent} accepted, ${failed} refused.`,
    });
    setSelected(new Set());
    refetch();
    refreshAll();
  }

  const busy =
    isResending ||
    scheduleRetries.isPending ||
    cancelSchedules.isPending ||
    excludeChosen.isPending ||
    includeChosen.isPending;

  /** What the stored schedule says about this row, when nothing is sending. */
  function scheduleBadge(row: LogRow) {
    const retry = retries[row.id];
    if (!retry) return <span className="text-xs text-muted-foreground">—</span>;
    if (retry.status === "scheduled") {
      return (
        <Badge variant="outline" className="gap-1">
          <CalendarClock className="h-3 w-3" /> Scheduled
        </Badge>
      );
    }
    if (retry.status === "sent") {
      return (
        <Badge variant="outline" className="gap-1 text-success">
          <CheckCircle2 className="h-3 w-3" /> Resent
        </Badge>
      );
    }
    if (retry.status === "cancelled") {
      return (
        <Badge
          variant="outline"
          className="gap-1"
          title={retry.last_error ?? ""}
        >
          <XCircle className="h-3 w-3" /> Cancelled
        </Badge>
      );
    }
    // The attempt count goes in the tooltip rather than a fourth column: the
    // difference between "attempt 1 failed, another is queued" and "gave up"
    // matters, but only to whoever stops to ask.
    const why =
      retry.attempt >= MAX_RETRY_ATTEMPTS
        ? `Gave up after ${MAX_RETRY_ATTEMPTS} attempts`
        : `Attempt ${retry.attempt} failed${retry.last_error_code ? ` (${retry.last_error_code})` : ""}`;
    return (
      <Badge
        variant="destructive"
        className="gap-1"
        title={retry.last_error ? `${why} - ${retry.last_error}` : why}
      >
        <XCircle className="h-3 w-3" /> Failed
      </Badge>
    );
  }

  /**
   * When the next attempt is due - and only that.
   *
   * The outcome lives in the Retry status column now, so repeating it here
   * said "Resent" twice on one row and told nobody anything new.
   */
  function nextRetryCell(row: LogRow) {
    const retry = retries[row.id];
    if (retry?.status !== "scheduled")
      return <span className="text-muted-foreground">—</span>;
    return (
      <span className="inline-flex items-center gap-1">
        <CalendarClock className="h-3 w-3 text-primary" />
        {formatIst(retry.not_before)}
        <span className="text-muted-foreground">
          · attempt {retry.attempt}/{MAX_RETRY_ATTEMPTS}
        </span>
      </span>
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{rows.length}</span>{" "}
          unresolved patient{rows.length === 1 ? "" : "s"}
          {tab !== "rate" && (
            <>
              {" "}
              with error code <span className="font-mono">{tab}</span>
            </>
          )}
          {schedulable && scheduledTotal > 0 && (
            <>
              {" "}
              ·{" "}
              <span className="font-medium text-foreground">
                {scheduledTotal}
              </span>{" "}
              scheduled
            </>
          )}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {isResending && countdown !== null && (
            <span className="text-xs text-muted-foreground">
              Next in {countdown}s…
            </span>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              refetch();
              refreshAll();
            }}
            disabled={busy}
          >
            {isRefetching ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : null}
            Refresh
          </Button>

          <Button
            variant="outline"
            size="sm"
            disabled={rows.length === 0}
            onClick={() =>
              downloadCsv(`journey-${journeyId}-failures-${tab}.csv`, [
                [
                  "Patient",
                  "Phone",
                  "Error",
                  "Last attempt",
                  "Next retry (IST)",
                ],
                ...rows.map((r) => [
                  patientName(r),
                  r.patient?.phone ?? "",
                  describeTwilioError(r.error_code, r.error_message),
                  r.sent_at ?? "",
                  openSchedule(r) ? formatIst(openSchedule(r)!.not_before) : "",
                ]),
              ])
            }
          >
            <Download className="mr-2 h-3.5 w-3.5" /> CSV
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={busy || chosenExcluded.length === 0}
            onClick={() => includeChosen.mutate()}
          >
            {includeChosen.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Undo2 className="h-3.5 w-3.5" />
            )}
            Include recipients ({chosenExcluded.length})
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={busy || chosen.length === 0}
            onClick={() => excludeChosen.mutate()}
          >
            {excludeChosen.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Ban className="h-3.5 w-3.5" />
            )}
            Exclude from sending ({chosen.length})
          </Button>

          {schedulable && chosenScheduled.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={busy}
              onClick={() => cancelSchedules.mutate()}
            >
              {cancelSchedules.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              Cancel schedule ({chosenScheduled.length})
            </Button>
          )}

          <Button
            variant={schedulable ? "outline" : "default"}
            size="sm"
            className="gap-1.5"
            disabled={busy || chosen.length === 0}
            onClick={() =>
              schedulable && waitingCount > 0
                ? setEarlyConfirmOpen(true)
                : resendNow()
            }
          >
            {isResending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCw className="h-3.5 w-3.5" />
            )}
            Retry selected ({chosen.length})
          </Button>

          {schedulable && (
            <Button
              size="sm"
              className="gap-1.5"
              disabled={busy || toSchedule.length === 0}
              onClick={() => setScheduleOpen(true)}
            >
              <CalendarClock className="h-3.5 w-3.5" />
              Schedule retry ({toSchedule.length})
            </Button>
          )}
        </div>
      </div>

      {stalled > 0 && (
        <div className="flex items-start gap-2 border-b bg-warning/10 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">
              {stalled} scheduled retr{stalled === 1 ? "y" : "ies"} came due and
              {stalled === 1 ? " has" : " have"} not been sent.
            </span>{" "}
            Nothing in this journey's queue has been attempted, which usually
            means the journey sender is not running rather than that these are
            still waiting their turn.
          </p>
        </div>
      )}

      <CardContent className="p-0">
        {isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No unresolved failures here.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={toggleAll}
                    disabled={busy}
                    aria-label="Select all"
                    className={
                      !allSelected && someSelected
                        ? "data-[state=unchecked]:bg-primary/30"
                        : ""
                    }
                  />
                </TableHead>
                <TableHead>Patient</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Failed at</TableHead>
                <TableHead>Error</TableHead>
                <TableHead>Retry status</TableHead>
                {schedulable && <TableHead>Next retry (IST)</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const state = sendStates[row.id]?.state;
                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Checkbox
                        checked={selected.has(row.id)}
                        onCheckedChange={() => toggleOne(row.id)}
                        disabled={busy}
                        aria-label={`Select ${patientName(row)}`}
                      />
                    </TableCell>
                    <TableCell className="font-medium">
                      {patientName(row)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {row.patient?.phone ?? "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {row.sent_at
                        ? format(new Date(row.sent_at), "MMM d, HH:mm")
                        : "—"}
                    </TableCell>
                    <TableCell
                      className="max-w-sm truncate text-xs text-destructive"
                      title={describeTwilioError(
                        row.error_code,
                        row.error_message,
                      )}
                    >
                      {describeTwilioError(row.error_code, row.error_message) ||
                        "—"}
                    </TableCell>
                    <TableCell>
                      {isExcluded(row) ? (
                        <Badge variant="outline" className="gap-1">
                          <Ban className="h-3 w-3" /> Excluded
                        </Badge>
                      ) : state === "queued" ? (
                        <Badge variant="outline">Queued</Badge>
                      ) : state === "sending" ? (
                        <Badge variant="outline" className="gap-1">
                          <Loader2 className="h-3 w-3 animate-spin" /> Sending
                        </Badge>
                      ) : state === "sent" ? (
                        <Badge variant="outline" className="gap-1 text-success">
                          <CheckCircle2 className="h-3 w-3" /> Sent
                        </Badge>
                      ) : state === "failed" ? (
                        <Badge
                          variant="destructive"
                          className="gap-1"
                          title={sendStates[row.id]?.error}
                        >
                          <XCircle className="h-3 w-3" /> Failed
                        </Badge>
                      ) : (
                        // No manual send in progress, so fall back to what the
                        // schedule says. This column used to sit empty unless
                        // somebody was watching a "Retry selected" run, which
                        // read as "nothing is happening" even with hundreds of
                        // retries queued.
                        scheduleBadge(row)
                      )}
                    </TableCell>
                    {schedulable && (
                      <TableCell className="whitespace-nowrap text-xs">
                        {nextRetryCell(row)}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Schedule retry for {toSchedule.length} patient
              {toSchedule.length === 1 ? "" : "s"}
            </DialogTitle>
            <DialogDescription>
              Meta refused these messages (63049) and allows a resend only 24
              hours after the refusal. Each patient goes once their own 24 hours
              are up, spread across the window below. If Meta refuses again the
              app waits 48 hours, then 72, and stops after {MAX_RETRY_ATTEMPTS}{" "}
              attempts.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="retry-window">
                Spread the sends over (hours)
              </Label>
              <Input
                id="retry-window"
                type="number"
                min={1}
                max={24}
                className="w-32"
                value={windowHours}
                onChange={(e) =>
                  setWindowHours(
                    Math.min(24, Math.max(1, Number(e.target.value) || 1)),
                  )
                }
              />
            </div>
            {preview && (
              <p className="text-sm text-muted-foreground">
                First send {formatIst(preview.first.toISOString())}, last by
                about {formatIst(preview.last.toISOString())}.
                {preview.waiting > 0 && (
                  <>
                    {" "}
                    {preview.waiting} patient
                    {preview.waiting === 1 ? " is" : "s are"} still inside the
                    24-hour wait and will go after it ends.
                  </>
                )}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setScheduleOpen(false)}>
              Cancel
            </Button>
            <Button
              className="gap-1.5"
              disabled={scheduleRetries.isPending || toSchedule.length === 0}
              onClick={() => scheduleRetries.mutate()}
            >
              {scheduleRetries.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CalendarClock className="h-3.5 w-3.5" />
              )}
              Schedule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={earlyConfirmOpen} onOpenChange={setEarlyConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retry now anyway?</AlertDialogTitle>
            <AlertDialogDescription>
              {waitingCount} of the selected patient
              {waitingCount === 1 ? "" : "s"} failed less than 24 hours ago.
              Meta asks for a 24-hour wait; sending sooner usually fails again
              and can block the patient for another day. “Schedule retry” waits
              for them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setEarlyConfirmOpen(false);
                resendNow();
              }}
            >
              Retry now
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
