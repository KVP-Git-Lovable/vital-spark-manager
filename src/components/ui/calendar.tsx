import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DayPicker } from "react-day-picker";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

/**
 * The date picker, styled with Tailwind classes rather than the library's CSS.
 *
 * ── Why the class names are spelled the way they are ──
 *
 * react-day-picker decides which class goes on which element by looking up
 * names from its own `UI` enum in this map. Version 9 renamed nearly all of
 * them: head_row became weekdays, head_cell became weekday, row became week,
 * cell became day, day became day_button, day_selected became selected, and
 * so on.
 *
 * The move to TanStack Start bumped this library from 8 to 9. The follow-up
 * fixed `IconLeft`/`IconRight` into `Chevron` because those are typed props
 * and the compiler complained; this map was left in version 8's vocabulary,
 * because `classNames` takes arbitrary string keys and a wrong one is not a
 * type error - it is simply never read. Every class in it silently stopped
 * being applied, and since this app never imports the library's stylesheet
 * there was nothing underneath: the weekday header collapsed into "Su" with
 * "MoTuWeThFrSa" run together, which is what the clinic saw on the
 * appointment filters.
 *
 * calendar.classnames.test.ts checks every key here against the enum the
 * installed library actually exports, so the next major version fails a test
 * instead of quietly unstyling every date field in the clinic.
 */
export type CalendarProps = React.ComponentProps<typeof DayPicker>;

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("p-3", className)}
      classNames={{
        // `relative` because the nav is a child of this element and is
        // positioned against it. Without it the arrows anchor to whatever
        // ancestor happens to be positioned - the page, in a popover - and
        // land outside the calendar entirely.
        months: "relative flex flex-col sm:flex-row gap-4",
        month: "flex flex-col gap-4",
        month_caption: "flex justify-center pt-1 relative items-center h-7",
        caption_label: "text-sm font-medium",
        nav: "absolute inset-x-0 top-1 flex items-center justify-between px-1 z-10",
        button_previous: cn(
          buttonVariants({ variant: "outline" }),
          "h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100",
        ),
        button_next: cn(
          buttonVariants({ variant: "outline" }),
          "h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100",
        ),
        month_grid: "w-full border-collapse",
        weekdays: "flex",
        weekday:
          "text-muted-foreground rounded-md w-9 font-normal text-[0.8rem]",
        week: "flex w-full mt-2",
        // No background here. aria-selected is on this element in version 9,
        // so an `aria-selected:bg-accent` on it beats the `selected` class
        // that paints the two ends of a range solid - they went white on
        // white. The ends and the middle are painted by their own keys below,
        // which is what version 9 provides them for. The inherited rules were
        // `[&:has([aria-selected])]` - a cell with a selected DESCENDANT -
        // which matched nothing here either way.
        day: "relative h-9 w-9 p-0 text-center text-sm focus-within:relative focus-within:z-20",
        day_button: cn(
          buttonVariants({ variant: "ghost" }),
          "h-9 w-9 p-0 font-normal aria-selected:opacity-100",
        ),
        range_start: "rounded-l-md",
        range_end: "rounded-r-md",
        range_middle:
          "aria-selected:bg-accent aria-selected:text-accent-foreground",
        selected:
          "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground",
        today: "bg-accent text-accent-foreground",
        outside:
          "outside text-muted-foreground opacity-50 aria-selected:bg-accent/50 aria-selected:text-muted-foreground aria-selected:opacity-30",
        disabled: "text-muted-foreground opacity-50",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === "left" ? (
            <ChevronLeft className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          ),
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

export { Calendar };
