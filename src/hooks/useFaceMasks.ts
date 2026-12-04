import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseFaceBoxes } from "@/lib/faceMask";
import { maskPhoto } from "@/lib/maskPhoto";

/**
 * The masked copies of the face photographs on screen, made once and kept.
 *
 * A face is shown to a prospective patient only as a copy with the eyes and
 * mouth burned out. This reads the copies that exist and makes the ones that
 * do not, so that by the time somebody presses "Show to patient" the pictures
 * are ready.
 *
 * ── Why it happens here and not in a nightly job ──
 *
 * The drawing needs a canvas, which only the browser has. The staff panel is
 * where a clinician looks before turning the screen round, so it is also the
 * natural place to prepare: at most five photographs per service, each done
 * once ever and recorded in patient_photo_masks.
 *
 * ── Why a failure is written down ──
 *
 * Every outcome is recorded, including "no face" and "unsure". Without that, a
 * close-up of a cheek with no eyes in it would be sent to the model on every
 * single page load, for ever, and cost a call each time. The photograph stays
 * withheld either way - only `masked` is ever shown.
 */

const BUCKET = "patient-photos";
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

/**
 * Masks attempted per visit to the panel, so one screen cannot run away.
 *
 * Twelve, not five. A service shows at most TOP_PATIENT_COUNT (5) patients and
 * each contributes a before AND an after, so a full set is ten. At five, a
 * panel could never finish one service in a sitting: the comparison is
 * all-or-nothing, so every pair whose second half fell outside the pass stayed
 * withheld, and the screen looked broken rather than busy. The ceiling still
 * holds - it is bounded by the top patients, and each photograph is masked
 * once ever - so this is the same guard with the right number in it.
 */
const PER_PASS = 12;

interface MaskRow {
  photo_id: string;
  masked_url: string | null;
  outcome: string;
}

export function useFaceMasks(photoIds: string[]) {
  const qc = useQueryClient();
  const [, bump] = useState(0);
  // Attempted this session, so a failure cannot loop while the row is being
  // written. Held in a ref rather than state: changing it must not re-render.
  const tried = useRef<Set<string>>(new Set());

  const key = [...photoIds].sort().join(",");

  const { data: rows = [] } = useQuery({
    queryKey: ["patient-photo-masks", key],
    enabled: photoIds.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("patient_photo_masks")
        .select("photo_id,masked_url,outcome")
        .in("photo_id", photoIds);
      if (error) throw error;
      return (data ?? []) as MaskRow[];
    },
  });

  useEffect(() => {
    const known = new Set(rows.map((r) => r.photo_id));
    const todo = photoIds.filter((id) => !known.has(id) && !tried.current.has(id)).slice(0, PER_PASS);
    if (!todo.length) return;

    let cancelled = false;

    const record = async (photoId: string, fields: Partial<MaskRow> & { outcome: string; reason?: string; confidence?: number; model?: string }) => {
      await supabase.from("patient_photo_masks").insert({ photo_id: photoId, ...fields });
    };

    void (async () => {
      for (const photoId of todo) {
        if (cancelled) return;
        tried.current.add(photoId);
        try {
          const { data, error } = await supabase.functions.invoke("photo-face-boxes", {
            body: { photo_id: photoId },
          });
          // A function can answer 200 with { error }, so both are checked -
          // the house convention for invoke in this app.
          if (error || data?.error) {
            await record(photoId, { outcome: "failed", reason: String(data?.error ?? error?.message ?? "").slice(0, 300) });
            continue;
          }

          const boxes = parseFaceBoxes(data?.boxes);
          if (!boxes) {
            // No face, or not sure enough to act on. Either way nothing is
            // drawn and the photograph stays withheld.
            const found = (data?.boxes as { faceFound?: unknown })?.faceFound;
            await record(photoId, { outcome: found === false ? "no_face" : "unsure", model: data?.model });
            continue;
          }

          const { data: photo } = await supabase
            .from("patient_photos").select("photo_url").eq("id", photoId).maybeSingle();
          if (!photo?.photo_url) {
            await record(photoId, { outcome: "failed", reason: "The photograph could not be read" });
            continue;
          }

          const blob = await maskPhoto(photo.photo_url, boxes);
          const path = `masked/${photoId}.jpg`;
          const { error: upload } = await supabase.storage
            .from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: true });
          if (upload) {
            await record(photoId, { outcome: "failed", reason: upload.message.slice(0, 300) });
            continue;
          }

          await record(photoId, {
            outcome: "masked",
            masked_url: `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`,
            confidence: boxes.confidence,
            model: data?.model,
          });
        } catch (e) {
          await record(photoId, { outcome: "failed", reason: (e instanceof Error ? e.message : "Unknown").slice(0, 300) });
        }
      }
      if (cancelled) return;
      await qc.invalidateQueries({ queryKey: ["patient-photo-masks"] });
      bump((n) => n + 1);
    })();

    return () => { cancelled = true; };
  }, [photoIds, rows, qc, key]);

  const byPhoto = new Map<string, string>();
  // Only a finished mask counts. no_face, unsure and failed all resolve to
  // nothing, and disclosedPhotoUrl turns that into "show initials".
  for (const row of rows) {
    if (row.outcome === "masked" && row.masked_url) byPhoto.set(row.photo_id, row.masked_url);
  }
  return byPhoto;
}
