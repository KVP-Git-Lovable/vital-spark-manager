import { useEffect, useState } from "react";
import { Link } from "@/lib/router-compat";
import { format } from "date-fns";
import { useReducedMotion } from "framer-motion";
import { ArrowRight, CheckCircle2, Clock, LogIn, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/hooks/useAuth";
import { useMyAttendanceToday } from "@/hooks/useMyAttendanceToday";
import { greeting } from "@/lib/attendance";
import { hoursLabel } from "@/lib/attendanceHistory";

/**
 * The working day, in the header instead of across the dashboard.
 *
 * This was a full-width card above the KPI row. The clinic's complaint was
 * space: a strip the width of the screen, carrying two buttons pressed twice
 * a day, pushing the numbers people actually come to the dashboard for below
 * the fold.
 *
 * So it is a single control in the header now, which has a second benefit the
 * card could never have: the header is on EVERY page, so the day can be
 * started from wherever somebody happens to be, not only from the dashboard.
 *
 * Nothing is lost. The card answered "am I clocked in?" without a tap, and
 * the trigger still does - the phase is in the dot and the running total is
 * on the face of it. Everything the card showed underneath, the two times,
 * today's hours, the week-off note, is one tap away in the popover rather
 * than occupying the page all day.
 *
 * Reading only, like the card before it: useMyAttendanceToday, never
 * useMyAttendanceDay. The camera, the face match and the retry count live on
 * /attendance, which owns them, and both buttons open that page rather than
 * marking the day here. Mounting the acting hook in the header would put the
 * camera state and the staff-photo query on every page in the app.
 *
 * Motion is transform and opacity only with a reduced-motion fallback, per
 * the house rule, and the trigger's width is held steady with tabular
 * numerals so a ticking total cannot nudge the icons beside it.
 */
const TICK_MS = 20_000;

export function MyDayStatus() {
  const { staffProfile } = useAuth();
  const { record, phase, buttons, closedToday, elapsed, hours } = useMyAttendanceToday();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);

  // The counter reads in minutes, so a per-second timer would redraw sixty
  // times for every change anyone can see - and this sits in the header of
  // every page now, so that waste would follow the user around.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (phase !== "running") return;
    const id = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(id);
  }, [phase]);

  // No staff record means no attendance to take - a patient-portal login, or
  // somebody whose staff row has not been linked yet.
  if (!staffProfile?.id) return null;

  const elapsedText = elapsed(now);
  const started = record?.check_in_time ? format(new Date(record.check_in_time), "h:mm a") : null;
  const ended = record?.check_out_time ? format(new Date(record.check_out_time), "h:mm a") : null;

  /** What the trigger says at a glance, and what a screen reader hears. */
  const face =
    phase === "running"
      ? { short: elapsedText ?? "Working", label: `Working${elapsedText ? `, ${elapsedText}` : ""}` }
      : phase === "complete"
        ? { short: elapsedText ?? "Done", label: `Day complete${elapsedText ? `, ${elapsedText}` : ""}` }
        : { short: "Start day", label: "Your day hasn't started" };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="my-day-trigger"
          aria-label={face.label}
          className={`group inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium
                      transition-colors md:h-9 md:px-3
                      ${phase === "not_started"
                        ? "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15"
                        : phase === "running"
                          ? "border-success/30 bg-success/10 text-success hover:bg-success/15"
                          : "border-border bg-muted/50 text-muted-foreground hover:bg-muted"}`}
        >
          {/* The phase, in one glyph, so the header reads without being read. */}
          {phase === "running" ? (
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
              {!reduced && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
              )}
              <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
            </span>
          ) : phase === "complete" ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
          ) : (
            <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden />
          )}
          {/* Hidden on a phone, where the header has no room for words - the
              glyph and its aria-label still carry the state there. */}
          <span className="hidden tabular-nums sm:inline">{face.short}</span>
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-72 p-0">
        <div className="border-b px-4 py-3">
          <p className="text-xs text-muted-foreground">
            {greeting()}{staffProfile.firstName ? `, ${staffProfile.firstName}` : ""}
          </p>
          <p className="mt-0.5 font-display text-base font-semibold">
            {phase === "not_started" && "Your day hasn't started"}
            {phase === "running" && (
              <>Working <span className="tabular-nums text-success">{elapsedText}</span></>
            )}
            {phase === "complete" && (
              <>Day complete <span className="tabular-nums">{elapsedText}</span></>
            )}
          </p>
        </div>

        <dl className="space-y-1.5 px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
              <LogIn className="h-3 w-3" />Started
            </dt>
            <dd className="tabular-nums">{started ?? "—"}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
              <LogOut className="h-3 w-3" />Ended
            </dt>
            <dd className="tabular-nums">{ended ?? "—"}</dd>
          </div>
          {hours !== null && (
            <div className="flex items-center justify-between gap-3">
              <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Clock className="h-3 w-3" />Today
              </dt>
              <dd className="tabular-nums">{hoursLabel(hours)}</dd>
            </div>
          )}
          {closedToday && (
            <p className="pt-1 text-[11px] text-muted-foreground">
              {closedToday === "Week off" ? "Week off" : closedToday} — you can still record it
            </p>
          )}
        </dl>

        {/* Links, not actions, exactly as the card had them: the day is marked
            on /attendance, which owns the camera. The spent one stays visible
            and disabled, because naming what already happened is what tells
            somebody where they are in their day. */}
        <div className="flex flex-col gap-2 border-t px-4 py-3">
          {phase !== "complete" && (
            <>
              {buttons.start.disabled ? (
                <Button type="button" size="sm" disabled data-testid="dash-start-my-day" className="w-full gap-2">
                  <LogIn className="h-4 w-4" />{buttons.start.label}
                </Button>
              ) : (
                <Button asChild size="sm" data-testid="dash-start-my-day" className="w-full gap-2">
                  <Link to="/attendance" onClick={() => setOpen(false)}>
                    <LogIn className="h-4 w-4" />{buttons.start.label}
                  </Link>
                </Button>
              )}
              {buttons.end.disabled ? (
                <Button type="button" size="sm" variant="outline" disabled data-testid="dash-end-my-day" className="w-full gap-2">
                  <LogOut className="h-4 w-4" />{buttons.end.label}
                </Button>
              ) : (
                <Button asChild size="sm" variant="outline" data-testid="dash-end-my-day" className="w-full gap-2">
                  <Link to="/attendance" onClick={() => setOpen(false)}>
                    <LogOut className="h-4 w-4" />{buttons.end.label}
                  </Link>
                </Button>
              )}
            </>
          )}
          <Button asChild size="sm" variant="ghost" className="w-full gap-1 text-xs text-muted-foreground">
            <Link to="/attendance" onClick={() => setOpen(false)}>
              History<ArrowRight className="h-3 w-3" />
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default MyDayStatus;
