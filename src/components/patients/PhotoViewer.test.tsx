import { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PhotoViewer, type ViewablePhoto } from "./PhotoViewer";

const PHOTOS: ViewablePhoto[] = [
  { id: "a", photo_url: "https://cdn.test/a.jpg", taken_at: "2026-09-10T04:30:00Z", procedures: { service_name: "Laser Toning" } },
  { id: "b", photo_url: "https://cdn.test/b.jpg", taken_at: "2026-09-11T04:30:00Z", procedures: null },
  { id: "c", photo_url: "https://cdn.test/c.jpg", taken_at: null, procedures: { service_name: "GFC" } },
];

function Harness({ start, photos = PHOTOS }: { start: number | null; photos?: ViewablePhoto[] }) {
  const [index, setIndex] = useState<number | null>(start);
  return <PhotoViewer photos={photos} index={index} onIndexChange={setIndex} patientName="Asha Rao" />;
}

// Exactly one <img> is on screen at a time, so role is the stable handle - the
// alt text varies with whether the photo has a service or a date.
const shownImage = () => screen.getByRole("img") as HTMLImageElement;

describe("PhotoViewer", () => {
  it("shows nothing until a photo is chosen", () => {
    render(<Harness start={null} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the photo that was clicked, not the first one", () => {
    render(<Harness start={2} />);
    expect(shownImage().src).toBe("https://cdn.test/c.jpg");
  });

  it("shows the image whole rather than cropped", () => {
    // The grid crops to a tidy square; the whole point of opening one is to see
    // all of it, so a lesion at the edge of frame is not cut off.
    render(<Harness start={0} />);
    expect(shownImage().className).toContain("object-contain");
    expect(shownImage().className).not.toContain("object-cover");
  });

  it("steps forward and back through the set", () => {
    render(<Harness start={0} />);
    fireEvent.click(screen.getByLabelText("Next photo"));
    expect(shownImage().src).toBe("https://cdn.test/b.jpg");
    fireEvent.click(screen.getByLabelText("Previous photo"));
    expect(shownImage().src).toBe("https://cdn.test/a.jpg");
  });

  it("moves with the arrow keys, which is how anyone compares visits", () => {
    render(<Harness start={0} />);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(shownImage().src).toBe("https://cdn.test/b.jpg");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(shownImage().src).toBe("https://cdn.test/a.jpg");
  });

  it("wraps at both ends instead of dead-ending", () => {
    render(<Harness start={0} />);
    fireEvent.click(screen.getByLabelText("Previous photo"));
    expect(shownImage().src).toBe("https://cdn.test/c.jpg");
    fireEvent.click(screen.getByLabelText("Next photo"));
    expect(shownImage().src).toBe("https://cdn.test/a.jpg");
  });

  it("says where you are in the set", () => {
    render(<Harness start={1} />);
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  it("hides the arrows when there is only one photo", () => {
    render(<Harness start={0} photos={[PHOTOS[0]]} />);
    expect(screen.queryByLabelText("Next photo")).toBeNull();
    expect(screen.queryByText(/of 1/)).toBeNull();
  });

  it("captions with the service, the date as dd/MM/yyyy, and the time", () => {
    render(<Harness start={0} />);
    // The DATE is asserted literally, not via toLocaleDateString: this caption
    // used to follow the machine's region, so a 10 September photo read
    // "9/10/2026" on a US-configured clinic PC and was taken for the 9th of
    // October.
    //
    // The TIME is matched by shape rather than literally, because this runner
    // has no timezone pinned - a literal would encode whichever zone it
    // happened to run in and fail on a machine set to another. What the time
    // actually formats to is proved exhaustively in dateInput.test.ts; what
    // matters here is that the viewer asks for it and the caption carries it.
    expect(
      screen.getByText(/^Laser Toning · 10\/09\/2026, \d{1,2}:\d{2} (AM|PM)$/),
    ).toBeInTheDocument();
  });

  it("does not print Invalid Date when the date is missing or unusable", () => {
    render(<Harness start={2} />);
    expect(screen.queryByText(/Invalid Date/)).toBeNull();
    expect(screen.getByText("GFC")).toBeInTheDocument();
  });

  it("says so when the photo will not load, rather than showing a broken frame", () => {
    render(<Harness start={0} />);
    fireEvent.error(shownImage());
    expect(screen.getByText(/could not be loaded/i)).toBeInTheDocument();
  });

  it("gives a failed photo's neighbour a fresh chance to load", () => {
    // Without resetting on change, one broken photo would make every photo
    // after it look broken too.
    render(<Harness start={0} />);
    fireEvent.error(shownImage());
    expect(screen.getByText(/could not be loaded/i)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Next photo"));
    expect(screen.queryByText(/could not be loaded/i)).toBeNull();
    expect(shownImage().src).toBe("https://cdn.test/b.jpg");
  });

  describe("downloading", () => {
    // The photos come from another origin, where a plain link's download
    // attribute is ignored. These hold the fetch-and-save that gets round it,
    // and the fallback for when it cannot.
    let saved: { name: string; href: string } | null;
    let opened: string | null;

    beforeEach(() => {
      saved = null;
      opened = null;
      vi.stubGlobal("URL", Object.assign(Object.create(URL), {
        createObjectURL: () => "blob:photo",
        revokeObjectURL: () => {},
      }));
      vi.spyOn(window, "open").mockImplementation((url) => { opened = String(url); return null; });
      // What the anchor was asked to save, rather than the anchor itself -
      // it is removed and its blob URL revoked the moment the click returns.
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        saved = { name: this.download, href: this.href };
      });
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it("offers a download, not a link to open by hand", () => {
      render(<Harness start={0} />);
      expect(screen.getByRole("button", { name: /download/i })).toBeTruthy();
      expect(screen.queryByRole("link", { name: /open original/i })).toBeNull();
    });

    it("fetches the photo and saves it under a name that says who it is", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true, blob: async () => new Blob(["x"], { type: "image/jpeg" }),
      }));
      render(<Harness start={0} />);
      fireEvent.click(screen.getByRole("button", { name: /download/i }));

      await waitFor(() => expect(saved).not.toBeNull());
      expect(fetch).toHaveBeenCalledWith("https://cdn.test/a.jpg");
      expect(saved!.name).toBe("Asha Rao - Laser Toning - 10-09-2026.jpg");
      expect(opened).toBeNull();
    });

    it("opens the photo instead when the download fails, rather than doing nothing", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
      render(<Harness start={0} />);
      fireEvent.click(screen.getByRole("button", { name: /download/i }));

      await waitFor(() => expect(opened).toBe("https://cdn.test/a.jpg"));
      expect(saved).toBeNull();
    });

    it("treats a non-OK response as a failure too", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));
      render(<Harness start={0} />);
      fireEvent.click(screen.getByRole("button", { name: /download/i }));

      await waitFor(() => expect(opened).toBe("https://cdn.test/a.jpg"));
    });
  });

  it("names the patient for a screen reader", () => {
    render(<Harness start={0} />);
    expect(screen.getByText(/Photo of Asha Rao/)).toBeInTheDocument();
  });
});

/**
 * Writing which photo this is, after it is already in.
 *
 * The clinic asked for this because a hairline close-up looks like every
 * other hairline close-up: "for many pics there will be so, in some nurses
 * will write some notes on it, so that it will be easy to identify". The
 * person who can say which is which is rarely the one who uploaded it, which
 * is why it has to work on a photo that is already there.
 */
function NoteHarness({
  start = 0,
  photos = PHOTOS,
  onSaveNote,
}: {
  start?: number | null;
  photos?: ViewablePhoto[];
  onSaveNote?: (id: string, note: string) => Promise<void>;
}) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <PhotoViewer
      photos={photos}
      index={index}
      onIndexChange={setIndex}
      patientName="Asha Rao"
      {...(onSaveNote ? { onSaveNote } : {})}
    />
  );
}

describe("a note on a photo", () => {
  it("is not offered at all on a screen that did not ask for it", () => {
    // The appointment sheet shows the same viewer and was not part of this
    // request. No handler, no note, nothing moved.
    render(<NoteHarness />);
    expect(screen.queryByText("Add a note")).toBeNull();
  });

  it("offers an empty photo somewhere to write", () => {
    render(<NoteHarness onSaveNote={vi.fn()} />);
    expect(screen.getByText("Add a note")).toBeTruthy();
  });

  it("shows the note already on the photo", () => {
    const photos = [{ ...PHOTOS[0]!, notes: "left temple, 3rd session" }];
    render(<NoteHarness photos={photos} onSaveNote={vi.fn()} />);
    expect(screen.getByText("left temple, 3rd session")).toBeTruthy();
  });

  it("saves what was typed, against the photo on screen", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<NoteHarness start={1} onSaveNote={save} />);
    fireEvent.click(screen.getByText("Add a note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "  crown, before  " } });
    fireEvent.click(screen.getByText("Save note"));
    // Trimmed, and against photo b - the one being looked at, not the first.
    await waitFor(() => expect(save).toHaveBeenCalledWith("b", "crown, before"));
  });

  it("opens with the note that is already there, so editing is not retyping", () => {
    const photos = [{ ...PHOTOS[0]!, notes: "crown" }];
    render(<NoteHarness photos={photos} onSaveNote={vi.fn()} />);
    fireEvent.click(screen.getByText("crown"));
    expect((screen.getByLabelText("Note on this photo") as HTMLTextAreaElement).value).toBe("crown");
  });

  it("keeps the text on screen when the save fails", async () => {
    // A note that disappears as though it saved is worse than one that
    // obviously did not.
    const save = vi.fn().mockRejectedValue(new Error("offline"));
    render(<NoteHarness onSaveNote={save} />);
    fireEvent.click(screen.getByText("Add a note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "nape" } });
    fireEvent.click(screen.getByText("Save note"));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect((screen.getByLabelText("Note on this photo") as HTMLTextAreaElement).value).toBe("nape");
  });

  it("lets an empty note through, so one can be taken off again", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const photos = [{ ...PHOTOS[0]!, notes: "wrong note" }];
    render(<NoteHarness photos={photos} onSaveNote={save} />);
    fireEvent.click(screen.getByText("wrong note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Save note"));
    await waitFor(() => expect(save).toHaveBeenCalledWith("a", ""));
  });

  it("does not let the arrow keys carry a half-typed note to another photo", () => {
    // The viewer steps through the set on the arrow keys. While somebody is
    // mid-sentence those belong to the caret.
    render(<NoteHarness onSaveNote={vi.fn()} />);
    fireEvent.click(screen.getByText("Add a note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "half a sen" } });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(shownImage().src).toBe("https://cdn.test/a.jpg");
    expect((screen.getByLabelText("Note on this photo") as HTMLTextAreaElement).value).toBe("half a sen");
  });

  it("does not let the chevrons do it either", () => {
    render(<NoteHarness onSaveNote={vi.fn()} />);
    fireEvent.click(screen.getByText("Add a note"));
    expect((screen.getByLabelText("Next photo") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("Previous photo") as HTMLButtonElement).disabled).toBe(true);
  });

  it("drops the draft when the photo changes underneath it", () => {
    // The viewer is told which photo to show from outside. If the index moves
    // while a draft is open, the draft must not sit there waiting to be saved
    // against whichever photo is now on screen.
    const save = vi.fn();
    const { rerender } = render(
      <PhotoViewer photos={PHOTOS} index={0} onIndexChange={() => {}} patientName="Asha Rao" onSaveNote={save} />,
    );
    fireEvent.click(screen.getByText("Add a note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "typed on A" } });
    rerender(
      <PhotoViewer photos={PHOTOS} index={2} onIndexChange={() => {}} patientName="Asha Rao" onSaveNote={save} />,
    );
    expect(screen.queryByLabelText("Note on this photo")).toBeNull();
    expect(screen.getByText("Add a note")).toBeTruthy();
  });

  it("backs Escape out of the note instead of shutting the viewer", () => {
    // One keystroke must not both close the note and close the viewer: the
    // typed text would be gone with nothing to recover it from.
    const closed = vi.fn();
    render(
      <PhotoViewer photos={PHOTOS} index={0} onIndexChange={closed} patientName="Asha Rao" onSaveNote={vi.fn()} />,
    );
    fireEvent.click(screen.getByText("Add a note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "mid-sentence" } });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closed).not.toHaveBeenCalledWith(null);
    expect(screen.queryByLabelText("Note on this photo")).toBeNull();
    // Second Escape, with no note open, closes the viewer as it always did.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closed).toHaveBeenCalledWith(null);
  });

  it("cancels back to the photo without saving", () => {
    const save = vi.fn();
    render(<NoteHarness onSaveNote={save} />);
    fireEvent.click(screen.getByText("Add a note"));
    fireEvent.change(screen.getByLabelText("Note on this photo"), { target: { value: "never mind" } });
    fireEvent.click(screen.getByText("Cancel"));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Add a note")).toBeTruthy();
  });
});
