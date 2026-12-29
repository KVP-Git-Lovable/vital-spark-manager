import { forwardRef, useState } from "react";
import { Input } from "@/components/ui/input";

/**
 * What a half-typed coordinate means for the stored value.
 *
 * Blank is a real answer here - "no clinic position set" - so it writes null.
 * A finished number writes itself. Anything else ("-", ".", "-.") is somebody
 * still typing, and writes nothing.
 */
export function readCoordinateDraft(text: string): { write: true; value: number | null } | { write: false } {
  const t = text.trim();
  if (!t) return { write: true, value: null };
  const n = Number(t);
  return Number.isFinite(n) ? { write: true, value: n } : { write: false };
}

interface CoordinateFieldProps
  extends Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> {
  /** The stored coordinate, or null when none is set. */
  value: number | null;
  onChange: (next: number | null) => void;
}

/**
 * A latitude or longitude box that can be typed into and can be left blank.
 *
 * The text being typed is held as text. Painting the stored number back on
 * every keystroke is what turned "12." into "12" and then "128", and wiped a
 * leading minus sign: neither is a number yet, and neither survived the
 * round trip. Leaving the box shows the stored value again.
 */
export const CoordinateField = forwardRef<HTMLInputElement, CoordinateFieldProps>(function CoordinateField(
  { value, onChange, onBlur, ...rest },
  ref,
) {
  // null means "no edit in hand, show the stored value". "" is an edit.
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <Input
      {...rest}
      ref={ref}
      inputMode="decimal"
      value={draft ?? (value === null || value === undefined ? "" : String(value))}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const read = readCoordinateDraft(raw);
        if (read.write && read.value !== value) onChange(read.value);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
});

export default CoordinateField;
