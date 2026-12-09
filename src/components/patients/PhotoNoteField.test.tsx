import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PhotoNoteField } from "./PhotoNoteField";

/**
 * The note editor is shared by the viewer on a patient's record and the Photos
 * module's dialog, so what it promises is pinned here rather than through
 * either of them.
 */
function Harness({ note, onSave }: { note?: string | null; onSave?: (n: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <PhotoNoteField
      note={note}
      draft={draft}
      onDraftChange={setDraft}
      saving={false}
      onSave={(n) => onSave?.(n)}
    />
  );
}

describe("PhotoNoteField", () => {
  it("invites a note on a photo that has none", () => {
    render(<Harness />);
    expect(screen.getByText("Add a note")).toBeTruthy();
    expect(screen.queryByLabelText("Note on this photo")).toBeNull();
  });

  it("shows the note a photo already carries, instead of the invitation", () => {
    render(<Harness note="left temple, 3rd session" />);
    expect(screen.getByText("left temple, 3rd session")).toBeTruthy();
    expect(screen.queryByText("Add a note")).toBeNull();
  });

  it("opens on the existing note, so editing is not retyping", () => {
    render(<Harness note="crown" />);
    fireEvent.click(screen.getByText("crown"));
    expect((screen.getByLabelText("Note on this photo") as HTMLTextAreaElement).value).toBe("crown");
  });

  it("hands back the trimmed text", () => {
    const save = vi.fn();
    render(<Harness onSave={save} />);
    fireEvent.click(screen.getByText("Add a note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "  nape  " } });
    fireEvent.click(screen.getByText("Save note"));
    expect(save).toHaveBeenCalledWith("nape");
  });

  it("lets an empty note through, so one can be taken off again", () => {
    const save = vi.fn();
    render(<Harness note="wrong note" onSave={save} />);
    fireEvent.click(screen.getByText("wrong note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "   " } });
    fireEvent.click(screen.getByText("Save note"));
    expect(save).toHaveBeenCalledWith("");
  });

  it("closes without saving on Cancel", () => {
    const save = vi.fn();
    render(<Harness onSave={save} />);
    fireEvent.click(screen.getByText("Add a note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "never mind" } });
    fireEvent.click(screen.getByText("Cancel"));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Add a note")).toBeTruthy();
  });

  it("holds both buttons shut while a save is in flight", () => {
    // Two clicks on Save would write the note twice.
    render(
      <PhotoNoteField note={null} draft="typing" onDraftChange={() => {}} saving onSave={() => {}} />,
    );
    expect((screen.getByText("Saving…").closest("button") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText("Cancel").closest("button") as HTMLButtonElement).disabled).toBe(true);
  });
});
