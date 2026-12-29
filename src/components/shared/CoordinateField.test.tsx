import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CoordinateField } from "./CoordinateField";

function Harness({ initial }: { initial: number | null }) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <>
      <CoordinateField aria-label="Clinic latitude" value={value} onChange={setValue} />
      <output data-testid="stored">{value === null ? "null" : String(value)}</output>
    </>
  );
}

const type = (box: HTMLElement, steps: string[]) => {
  for (const text of steps) fireEvent.change(box, { target: { value: text } });
};

describe("CoordinateField", () => {
  it("keeps the decimal point while 12.879 is typed", () => {
    render(<Harness initial={null} />);
    const box = screen.getByLabelText("Clinic latitude") as HTMLInputElement;
    type(box, ["1", "12", "12."]);
    expect(box.value).toBe("12.");
    type(box, ["12.8", "12.87", "12.879"]);
    expect(box.value).toBe("12.879");
    expect(screen.getByTestId("stored").textContent).toBe("12.879");
  });

  it("keeps a leading minus sign and the stored value until a number follows", () => {
    render(<Harness initial={74.85} />);
    const box = screen.getByLabelText("Clinic latitude") as HTMLInputElement;
    type(box, ["-"]);
    expect(box.value).toBe("-");
    expect(screen.getByTestId("stored").textContent).toBe("74.85");
    type(box, ["-3", "-33.9"]);
    expect(screen.getByTestId("stored").textContent).toBe("-33.9");
  });

  it("keeps trailing zeros while typing", () => {
    render(<Harness initial={null} />);
    const box = screen.getByLabelText("Clinic latitude") as HTMLInputElement;
    type(box, ["12.0"]);
    expect(box.value).toBe("12.0");
  });

  it("stores no position when the box is cleared", () => {
    render(<Harness initial={12.879091} />);
    const box = screen.getByLabelText("Clinic latitude") as HTMLInputElement;
    expect(box.value).toBe("12.879091");
    type(box, [""]);
    expect(screen.getByTestId("stored").textContent).toBe("null");
  });

  it("shows the stored value again after leaving a half-typed box", () => {
    render(<Harness initial={12.5} />);
    const box = screen.getByLabelText("Clinic latitude") as HTMLInputElement;
    type(box, ["-"]);
    fireEvent.blur(box);
    expect(box.value).toBe("12.5");
  });
});
