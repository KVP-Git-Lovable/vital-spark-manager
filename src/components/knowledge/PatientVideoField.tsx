import { useState } from "react";
import { Film, Link2, Plus, Trash2 } from "lucide-react";
import { articleResources, resourceSchema, type KnowledgeResource } from "@/lib/knowledge";
import { embeddableVideo, VIDEO_PROVIDER_LABEL } from "@/lib/videoEmbed";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Where a doctor puts the video the patient watches.
 *
 * It already was possible - a video is a resource, and the resource editor
 * has had a "Video link" type all along. Nobody used it, and the reason is
 * structural rather than a matter of taste: the resource editor is rendered
 * behind `!patientOnly` (ArticleEditor), and "Write patient summary" opens
 * the editor in exactly that mode. The one person writing the patient version
 * had no way to attach anything to it.
 *
 * So this sits inside the patient section, in both modes, next to the words
 * it belongs with - and it says up front which links will play, because the
 * clinic's three existing "video" resources are American Academy of
 * Dermatology web pages, one of them titled "embedded educational video".
 * They are links, they have always rendered as links, and nothing about that
 * is obvious from the resource list.
 */

/** Matches the cap ResourceEditor enforces and the database guard rejects. */
const MAX_RESOURCES = 50;

const REFUSED =
  "That is a web page, not a video it can play. YouTube and Vimeo links play here; " +
  "anything else belongs under Attachments as a reference link.";

export function PatientVideoField({
  value,
  onChange,
}: {
  value: KnowledgeResource[];
  /** Functional, deliberately: ResourceEditor writes back the array it
   *  captured at render, so a plain `onChange([...value, next])` from here
   *  can be overwritten by an upload that finishes a moment later. */
  onChange: (update: (current: KnowledgeResource[]) => KnowledgeResource[]) => void;
}) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  const videos = articleResources(value).filter((r) => r.kind === "video");
  const preview = embeddableVideo(url.trim());

  const add = () => {
    const trimmed = url.trim();
    const video = embeddableVideo(trimmed);
    if (!video) { setError(REFUSED); return; }
    if (value.length >= MAX_RESOURCES) {
      setError(`An article can hold ${MAX_RESOURCES} attachments and links. Remove one first.`);
      return;
    }
    // resourceSchema requires a non-empty title, so one is always supplied -
    // a resource that fails the schema is dropped silently on the next read.
    const parsed = resourceSchema.safeParse({
      id: crypto.randomUUID(),
      kind: "video",
      title: title.trim() || VIDEO_PROVIDER_LABEL[video.provider],
      url: trimmed,
    });
    if (!parsed.success) { setError("That address could not be saved as a video."); return; }

    onChange((current) => [...current, parsed.data]);
    setUrl(""); setTitle(""); setError(null);
  };

  const remove = (id: string) => onChange((current) => current.filter((r) => r.id !== id));

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <Film className="h-4 w-4 text-primary" aria-hidden /> Video for patients
        </h3>
        <p className="text-xs text-muted-foreground">
          Paste a YouTube or Vimeo link and it plays inside the patient view, without sending anyone to YouTube.
        </p>
      </div>

      {videos.length > 0 && (
        <ul className="space-y-1.5">
          {videos.map((v) => {
            const plays = !!v.path || !!embeddableVideo(v.url);
            return (
              <li key={v.id} className="flex items-start justify-between gap-3 rounded-md border px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{v.title}</p>
                  {/* The clinic's existing entries say "video" and are pages.
                      Saying so here is the only place they would find out. */}
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    {plays
                      ? <>Plays in the patient view</>
                      : <><Link2 className="h-3 w-3 shrink-0" aria-hidden /> Shown as a link — not a video it can play</>}
                  </p>
                </div>
                <Button
                  size="icon" variant="ghost" aria-label={`Remove ${v.title}`}
                  onClick={() => remove(v.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Input
          type="url"
          aria-label="YouTube or Vimeo link"
          placeholder="https://www.youtube.com/watch?v=…"
          value={url}
          onChange={(e) => { setUrl(e.target.value); setError(null); }}
        />
        <Button variant="outline" onClick={add} disabled={!url.trim()}>
          <Plus className="mr-2 h-4 w-4" aria-hidden /> Add video
        </Button>
      </div>
      <Input
        aria-label="Video title"
        placeholder="What to call it (optional)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={300}
      />

      {error && <p className="text-sm text-destructive">{error}</p>}

      {preview && !error && (
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">This is what the patient will see</Label>
          <div className="aspect-video w-full overflow-hidden rounded-lg border bg-black">
            <iframe
              src={preview.embedUrl}
              title="Video preview"
              className="h-full w-full"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        </div>
      )}
    </section>
  );
}
