import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Animation, DayFlag, SelectionState, UI } from "react-day-picker";

/**
 * Every class name the calendar sets must be one the library will read.
 *
 * react-day-picker's `classNames` is a plain string-keyed record. A key it
 * does not recognise is not an error and not a warning - it is simply never
 * looked up, and the class silently never reaches the DOM.
 *
 * That is how the clinic ended up with a date picker whose weekday header
 * read "Su" and then "MoTuWeThFrSa" run together. The TanStack Start upgrade
 * took the library from 8 to 9, which renamed head_row to weekdays, cell to
 * day, day to day_button and most of the rest. The typecheck pass that
 * followed fixed `IconLeft`/`IconRight`, because those are typed and the
 * compiler could see them, and left this map untouched because nothing could.
 *
 * So the check is made here instead, against the enums the installed version
 * exports. A future major version that renames them again fails this test
 * rather than quietly stripping the styling off every date field in the app.
 */

const VALID = new Set<string>([
  ...Object.values(UI),
  ...Object.values(DayFlag),
  ...Object.values(SelectionState),
  ...Object.values(Animation),
]);

/** The keys of the classNames object literal in calendar.tsx. */
function calendarClassNameKeys(): string[] {
  const src = readFileSync("src/components/ui/calendar.tsx", "utf8");
  const start = src.indexOf("classNames={{");
  expect(
    start,
    "calendar.tsx no longer has a classNames map - this test has gone stale",
  ).toBeGreaterThan(-1);
  const body = src.slice(start, src.indexOf("...classNames", start));
  // Keys at the top level of the literal: `name:` at the start of a line.
  return [...body.matchAll(/^\s{8}([a-z_]+):/gm)].map((m) => m[1] ?? "");
}

describe("the calendar's class names", () => {
  const keys = calendarClassNameKeys();

  it("finds the map it is meant to be checking", () => {
    // Zero keys would mean the regex had rotted and every assertion below was
    // passing over an empty list.
    expect(keys.length).toBeGreaterThan(10);
  });

  it("uses only names this version of react-day-picker reads", () => {
    const unknown = keys.filter((key) => !VALID.has(key));
    expect(
      unknown,
      `not read by react-day-picker: ${unknown.join(", ")}`,
    ).toEqual([]);
  });

  it("styles the parts that collapse without them", () => {
    // The weekday header and the week rows are the ones that had no layout of
    // their own: with these missing the header ran together into one word.
    for (const required of [
      UI.Weekdays,
      UI.Weekday,
      UI.Week,
      UI.Day,
      UI.DayButton,
      UI.MonthGrid,
    ]) {
      expect(keys, `${required} is not styled`).toContain(required);
    }
  });

  it("does not carry version 8's names any more", () => {
    // Named explicitly so the failure says what happened rather than just
    // "unknown key": these are what the clinic's calendar was dressed in.
    for (const old of [
      "head_row",
      "head_cell",
      "row",
      "cell",
      "day_selected",
      "nav_button",
      "caption",
      "table",
    ]) {
      expect(
        keys,
        `${old} is a react-day-picker 8 name and is never read`,
      ).not.toContain(old);
    }
  });
});
