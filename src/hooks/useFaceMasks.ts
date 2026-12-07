import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  /** Absent until the migration that adds it has been applied. */
  confirmed_no_face_at?: string | null;
}

/** What is known about one photograph, as a card needs to read it. */
export interface MaskState {
  /** The copy with the bars burned in, if one was drawn. */
  maskedUrl: string | null;
  /** masked | no_face | unsure | failed. */
  outcome: string;
  /** A clinician has looked at it and says nobody is identifiable. */
  confirmedNoFace: boolean;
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
        // Every column, not a list. The two confirmation columns arrive in a
        // migration that is applied separately from this build, and PostgREST
        // rejects the whole request if a named column does not exist yet. With
        // `*` the field is simply absent until then, which reads as "not
        // confirmed" below - exactly the behaviour this screen had before.
        .select("*")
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

    const record = async (photoId: string, fields: { outcome: string; masked_url?: string | null; reason?: string; confidence?: number; model?: string }) => {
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

  /**
   * Every photograph's state, not just the finished masks.
   *
   * It used to return only the masked addresses, which made "no mask yet"
   * indistinguishable from "there is no face in this picture". A card needs
   * to tell them apart: the first is the model still working, the second is
   * something only a clinician can settle.
   */
  const byPhoto = useMemo(() => {
    const map = new Map<string, MaskState>();
    for (const row of rows) {
      map.set(row.photo_id, {
        maskedUrl: row.outcome === "masked" ? row.masked_url : null,
        outcome: row.outcome,
        confirmedNoFace: !!row.confirmed_no_face_at,
      });
    }
    return map;
  }, [rows]);

  /**
   * Record that a clinician has looked at these photographs and found nobody
   * identifiable in them.
   *
   * An UPDATE, not an insert: the row already exists, written by the pass
   * above when the model answered "no face". Only the two confirmation
   * columns can be written from a staff session - the grant in the migration
   * sees to that - so this cannot repoint a mask at another address.
   */
  const confirmNoFace = useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    const { data: auth } = await supabase.auth.getUser();
    const patch = {
      confirmed_no_face_at: new Date().toISOString(),
      confirmed_no_face_by: auth?.user?.id ?? null,
    };
    const { error } = await supabase
      .from("patient_photo_masks")
      // Cast until `npx supabase gen types` is re-run against the migration
      // that adds these two columns. Remove it then; nothing else needs it.
      .update(patch as never)
      .in("photo_id", ids);
    if (error) throw error;
    await qc.invalidateQueries({ queryKey: ["patient-photo-masks"] });
  }, [qc]);

  return { byPhoto, confirmNoFace };
}
