import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Pencil } from "lucide-react";

interface PhotoNoteFieldProps {
  /** The note currently saved against the photo. */
  note?: string | null;
  /** The note being typed, or null when nobody is typing one. */
  draft: string | null;
  onDraftChange: (draft: string | null) => void;
  saving: boolean;
  /** Called with the trimmed text; it may reject, and the draft is kept if it does. */
  onSave: (note: string) => void;
}

/**
 * Writing down which photo this is.
 *
 * A hairline close-up looks like every other hairline close-up, so the clinic
 * asked to be able to label them. The person who can say which is which is
 * rarely the one who uploaded it, so this is for a photo already in - and it
 * appears both in the viewer on a patient's record and in the Photos module,
 * from the same component, so the two cannot drift apart.
 *
 * The draft lives in the caller, because the caller is the one that knows when
 * it must be abandoned: the viewer drops it when the photo changes beneath it,
 * and holds the gallery still while it is open.
 */
export function PhotoNoteField({ note, draft, onDraftChange, saving, onSave }: PhotoNoteFieldProps) {
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => onDraftChange(note ?? "")}
        className="flex w-full items-start gap-2 rounded-md px-1 py-0.5 text-left hover:bg-muted/60"
      >
        <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className={note ? "text-sm whitespace-pre-wrap" : "text-sm text-muted-foreground"}>
          {note || "Add a note"}
        </span>
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <Textarea
        autoFocus
        rows={2}
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        placeholder="Which photo is this? e.g. left temple, 3rd session"
        aria-label="Note on this photo"
        className="text-sm"
      />
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={saving} onClick={() => onDraftChange(null)}>
          Cancel
        </Button>
        <Button size="sm" disabled={saving} onClick={() => onSave(draft.trim())}>
          {saving ? "Saving…" : "Save note"}
        </Button>
      </div>
    </div>
  );
}

export default PhotoNoteField;
