import { useCallback, useEffect, useState } from "react";
import { displayDateTime } from "@/lib/dateInput";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, Download, ImageOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { photoFileName } from "@/lib/photoDownload";
import { PhotoNoteField } from "@/components/patients/PhotoNoteField";

export interface ViewablePhoto {
  id: string;
  photo_url: string;
  taken_at?: string | null;
  procedures?: { service_name?: string | null } | null;
  /** What somebody wrote on this photo to say which one it is. */
  notes?: string | null;
}

interface PhotoViewerProps {
  photos: ViewablePhoto[];
  /** Index of the photo to show; null closes the viewer. */
  index: number | null;
  onIndexChange: (index: number | null) => void;
  patientName?: string;
  /**
   * Save a note against a photo. Omit it and the note section does not appear
   * at all, so a screen that only shows photos is left exactly as it was.
   */
  onSaveNote?: (photoId: string, note: string) => Promise<void>;
}

/**
 * Full-size viewer for a patient's photos.
 *
 * The grid crops its thumbnails to a tidy square (object-cover), which is fine
 * for picking one out and wrong for looking at one: a lesion at the edge of the
 * frame is simply not in the thumbnail. Here the image is contained, never
 * cropped, and never enlarged past its natural size - an upscaled clinical
 * photo invents detail that was never captured.
 *
 * Opening one photo opens the set: staff compare a site across visits, so the
 * arrow keys and the on-screen chevrons step through the same list the grid
 * shows, in the same order.
 */
export function PhotoViewer({ photos, index, onIndexChange, patientName, onSaveNote }: PhotoViewerProps) {
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The note being typed, or null when nobody is typing one. */
  const [draft, setDraft] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const editing = draft !== null;
  const open = index !== null && index >= 0 && index < photos.length;
  const photo = open ? photos[index] : null;

  const step = useCallback(
    (delta: number) => {
      if (index === null || photos.length === 0) return;
      // Moving to the next photo while somebody is mid-sentence would throw
      // the sentence away, so the whole set holds still until they are done.
      if (editing) return;
      // Wraps, so the last photo's "next" is the first - with a handful of
      // photos that is friendlier than a dead-ended button.
      onIndexChange((index + delta + photos.length) % photos.length);
    },
    [index, photos.length, onIndexChange, editing],
  );

  // A new photo deserves a fresh attempt at loading, even if the last one 404'd.
  useEffect(() => setFailed(false), [photo?.id]);
  // ...and a closed note editor, so a draft cannot follow you to another photo.
  useEffect(() => setDraft(null), [photo?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // While a note is open the arrows belong to the caret, not the gallery.
      if (editing) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step, editing]);

  if (!photo) return null;

  const takenAt = photo.taken_at ? new Date(photo.taken_at) : null;
  const caption = [
    photo.procedures?.service_name,
    // Time as well as the date, matching the grid this opens from: two
    // photos of the same patient on the same afternoon are otherwise
    // indistinguishable once one is open full screen.
    takenAt && !Number.isNaN(takenAt.getTime()) ? displayDateTime(takenAt) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onIndexChange(null)}>
      {/* The dialog's own close button is dark-on-dark over a photo, so it gets a
          translucent chip here - it sits on the image, not on the card. */}
      <DialogContent
        onEscapeKeyDown={(e) => {
          // Escape backs out of the note first. Closing the viewer and losing
          // what somebody had typed on the same keystroke is not a choice they
          // were offered.
          if (!editing) return;
          e.preventDefault();
          setDraft(null);
        }}
        /* A column, not the dialog's default grid: the photo takes what is left
           after the note and the caption, rather than shoving them off the bottom
           of a short window. overflow-hidden only clips the corners now, because
           nothing overflows any more - before, it also killed the scrolling the
           base dialog provides, so a tall photo put the note out of reach. */
        className="flex max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-5xl flex-col overflow-hidden p-0 gap-0
                   [&>button]:right-3 [&>button]:top-3 [&>button]:rounded-full [&>button]:bg-black/50
                   [&>button]:p-1.5 [&>button]:text-white [&>button]:opacity-100 [&>button]:hover:bg-black/70"
      >
        {/* Radix needs an accessible title; the caption below carries it visually. */}
        <DialogTitle className="sr-only">
          {patientName ? `Photo of ${patientName}` : "Patient photo"}
          {caption ? ` — ${caption}` : ""}
        </DialogTitle>

        <div className="relative flex min-h-[180px] items-center justify-center overflow-hidden bg-black/95">
          {failed ? (
            <div className="flex flex-col items-center gap-2 py-24 text-white/70">
              <ImageOff className="h-8 w-8" />
              <span className="text-sm">This photo could not be loaded.</span>
            </div>
          ) : (
            <img
              src={photo.photo_url}
              alt={caption || "Patient photo"}
              // Contained and never upscaled - see the note above.
              // Capped against the window, not against the box around it: as a
              // flex child, max-height:100% had nothing definite to resolve
              // against, so a tall portrait rendered at its full height and the
              // note below it was cut off with no way to scroll to it. What is
              // subtracted is the strip underneath - about 89px at rest, 189
              // with the note open - so the whole of it always stays on screen.
              className={`max-w-full w-auto object-contain ${
                editing ? "max-h-[calc(92dvh-13rem)]" : "max-h-[calc(92dvh-7rem)]"
              }`}
              onError={() => setFailed(true)}
            />
          )}

          {photos.length > 1 && (
            <>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Previous photo"
                disabled={editing}
                className="absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full opacity-80 hover:opacity-100 disabled:opacity-30"
                onClick={() => step(-1)}
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Next photo"
                disabled={editing}
                className="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full opacity-80 hover:opacity-100 disabled:opacity-30"
                onClick={() => step(1)}
              >
                <ChevronRight className="h-5 w-5" />
              </Button>
            </>
          )}
        </div>

        {/* Everything under the photo, in one block: shrink-0 keeps it on screen
            whatever shape the photo above it is. */}
        <div className="shrink-0 space-y-2 border-t px-4 py-2.5">
          {/* The note. Written after the photograph is in, which is the whole
              point: the nurse who can say which one this is is rarely the person
              who uploaded it. Absent on screens that did not ask for it. */}
          {onSaveNote && (
            <PhotoNoteField
              note={photo.notes}
              draft={draft}
              onDraftChange={setDraft}
              saving={savingNote}
              onSave={async (note) => {
                setSavingNote(true);
                try {
                  await onSaveNote(photo.id, note);
                  setDraft(null);
                } catch (e) {
                  // Left open with the text still in it: a note that failed to
                  // save must not vanish as if it had.
                  toast.error("Could not save the note", {
                    description: e instanceof Error ? e.message : "Please try again",
                  });
                } finally {
                  setSavingNote(false);
                }
              }}
            />
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{caption || "Photo"}</p>
              {photos.length > 1 && (
                <p className="text-xs text-muted-foreground">
                  {(index ?? 0) + 1} of {photos.length}
                </p>
              )}
            </div>
            {/* The photos are served from another origin, where the download
                attribute on a plain link is ignored and the browser navigates
                instead - which is why this used to be "Open original". Fetching
                the bytes and saving the blob gets round that, because the blob
                URL is this page's own. Reading them is already known to be
                allowed: photoHashImage.ts fetches these same URLs to fingerprint
                them. If it ever is not, the old behaviour is the fallback below,
                so the button is never silently ignored. */}
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 shrink-0"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  const response = await fetch(photo.photo_url);
                  if (!response.ok) throw new Error(String(response.status));
                  const blob = await response.blob();
                  const href = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = href;
                  link.download = photoFileName({
                    patientName,
                    takenAt: photo.taken_at,
                    serviceName: photo.procedures?.service_name,
                    url: photo.photo_url,
                  });
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  URL.revokeObjectURL(href);
                } catch {
                  toast.error("Could not download the photo - opening it instead.");
                  window.open(photo.photo_url, "_blank", "noopener,noreferrer");
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              {saving ? "Saving…" : "Download"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default PhotoViewer;
