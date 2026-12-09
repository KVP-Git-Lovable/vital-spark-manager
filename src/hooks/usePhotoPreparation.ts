import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseAreaBox, parseFaceBoxes, type NormalisedBox } from "@/lib/faceMask";
import { maskPhoto, MASK_RECIPE } from "@/lib/maskPhoto";

/**
 * Getting a patient photograph ready to be shown to another patient.
 *
 * Two jobs, one model call. A face has to have its eyes and mouth covered
 * before anybody else sees it, and every photograph has to be framed on the
 * area that was actually treated - a prospective patient looking at a whole
 * head cannot see what changed on a cheek. photo-face-boxes answers both in
 * one reply, so this asks once per photograph and writes both rows.
 *
 * ── Why it happens here and not in a nightly job ──
 *
 * The drawing needs a canvas, which only the browser has. The staff panel is
 * where a clinician looks before turning the screen round, so it is also the
 * natural place to prepare: a bounded handful per visit, each photograph done
 * once ever.
 *
 * ── Why a failure is written down ──
 *
 * Every outcome is recorded, including "no face" and "the area is not in this
 * picture". Without that, a close-up of a cheek with no eyes in it would be
 * sent to the model on every single page load, for ever, and cost a call each
 * time. The photograph stays withheld either way.
 */

const BUCKET = "patient-photos";
const SUPABASE_URL = import.meta.env["VITE_SUPABASE_URL"];

/**
 * Photographs prepared per visit to the panel, so one screen cannot run away.
 *
 * Twelve. A service shows at most TOP_PATIENT_COUNT (5) patients and each
 * contributes a before AND an after, so a full set is ten. At five, a panel
 * could never finish one service in a sitting: a pair is all-or-nothing, so
 * every pair whose second half fell outside the pass stayed hidden and the
 * screen looked broken rather than busy.
 */
const PER_PASS = 12;

/**
 * How many photographs are prepared at once.
 *
 * Three. One at a time made a first visit wait two minutes; all ten at once
 * would put ten model calls and ten full-size canvases on a reception desk
 * computer in the same breath.
 */
const SIDE_BY_SIDE = 3;

/** What the panel needs prepared, per photograph. */
export interface PhotoToPrepare {
  id: string;
  /** The clinic's words for the treated area, which the model is given. */
  area: string | null;
  /** Face areas need a cover drawn; a hand or a neck needs only the frame. */
  needsMask: boolean;
}

/** What is known about one photograph. */
export interface PhotoState {
  /** The copy with the eyes and mouth smudged out, if one has been drawn. */
  maskedUrl: string | null;
  /** masked | no_face | unsure | failed, or null when never attempted. */
  maskOutcome: string | null;
  /** A clinician has looked at it and says nobody is identifiable. */
  confirmedNoFace: boolean;
  /** Where the treated area sits, in fractions of the image. */
  frame: NormalisedBox | null;
  /** framed | not_found | failed, or null when never attempted. */
  frameOutcome: string | null;
}

interface MaskRow {
  photo_id: string;
  masked_url: string | null;
  outcome: string;
  /** Absent until the migration that adds it has been applied. */
  confirmed_no_face_at?: string | null;
  mask_recipe?: string | null;
}

interface FrameRow {
  photo_id: string;
  box: unknown;
  outcome: string;
}

const EMPTY: PhotoState = {
  maskedUrl: null, maskOutcome: null, confirmedNoFace: false,
  frame: null, frameOutcome: null,
};

const readBox = (value: unknown): NormalisedBox | null => {
  if (!value || typeof value !== "object") return null;
  const { x, y, w, h } = value as Record<string, unknown>;
  const ok = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  if (!ok(x) || !ok(y) || !ok(w) || !ok(h)) return null;
  return { x: x as number, y: y as number, w: w as number, h: h as number };
};

export function usePhotoPreparation(photos: PhotoToPrepare[]) {
  const qc = useQueryClient();
  const [, bump] = useState(0);
  // Attempted this session, so a failure cannot loop while the row is being
  // written. Held in a ref rather than state: changing it must not re-render.
  const tried = useRef<Set<string>>(new Set());

  const ids = useMemo(() => [...new Set(photos.map((p) => p.id))].sort(), [photos]);
  const key = ids.join(",");

  const { data: maskRows = [], isLoading: masksLoading } = useQuery({
    queryKey: ["patient-photo-masks", key],
    enabled: ids.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      // Every column, not a list. mask_recipe and the confirmation columns
      // arrive in a migration applied separately from this build, and
      // PostgREST rejects the whole request if a named column is missing.
      const { data, error } = await supabase
        .from("patient_photo_masks").select("*").in("photo_id", ids);
      if (error) throw error;
      return (data ?? []) as MaskRow[];
    },
  });

  const { data: frameRows = [], isLoading: framesLoading } = useQuery({
    queryKey: ["patient-photo-frames", key],
    enabled: ids.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("patient_photo_frames" as never).select("*").in("photo_id", ids);
      // The table arrives with the same migration. Until then this is simply
      // "nothing is framed yet", which is true, rather than a broken screen.
      if (error) return [] as FrameRow[];
      return (data ?? []) as unknown as FrameRow[];
    },
  });

  const byPhoto = useMemo(() => {
    const map = new Map<string, PhotoState>();
    for (const id of ids) map.set(id, { ...EMPTY });
    for (const row of maskRows) {
      const at = map.get(row.photo_id) ?? { ...EMPTY };
      // Legacy rows predate mask_recipe. Keep their existing masked copy on
      // screen while the pass below draws its replacement; hiding it until the
      // redraw finishes makes photographs that were already available vanish.
      const recipe = row.mask_recipe ?? null;
      const usable = recipe === MASK_RECIPE || recipe === null;
      map.set(row.photo_id, {
        ...at,
        maskedUrl: row.outcome === "masked" && usable ? row.masked_url : null,
        maskOutcome: row.outcome,
        confirmedNoFace: !!row.confirmed_no_face_at,
      });
    }
    for (const row of frameRows) {
      const at = map.get(row.photo_id) ?? { ...EMPTY };
      map.set(row.photo_id, {
        ...at,
        frame: row.outcome === "framed" ? readBox(row.box) : null,
        frameOutcome: row.outcome,
      });
    }
    return map;
  }, [ids, maskRows, frameRows]);

  /**
   * The photographs waiting their turn, and how many are being worked on.
   *
   * Refs, because the work must outlive a re-render. This used to be a loop
   * inside the effect, one photograph at a time, refreshing the screen only
   * when the whole pass was over: ten photographs at about twelve seconds
   * each left a panel with nothing on it for two minutes. Now a few run side
   * by side and each pair appears as soon as its own two halves are done.
   */
  const queue = useRef<Array<{ photo: PhotoToPrepare; state: PhotoState }>>([]);
  const working = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const pump = useCallback(() => {
    while (alive.current && working.current < SIDE_BY_SIDE) {
      const next = queue.current.shift();
      if (!next) return;
      working.current += 1;
      void prepareOne(next.photo, next.state).finally(async () => {
        working.current -= 1;
        // Even when the panel has closed: a row was written, and the next
        // panel to open must read it rather than a stale empty answer -
        // which is how the same photograph came to be prepared twice.
        await qc.invalidateQueries({ queryKey: ["patient-photo-masks"] });
        await qc.invalidateQueries({ queryKey: ["patient-photo-frames"] });
        if (!alive.current) return;
        bump((n) => n + 1);
        pump();
      });
    }
  }, [qc]);

  useEffect(() => {
    // Empty query data during the first render is not evidence that a photo
    // has never been prepared. Wait for both saved-row reads before deciding,
    // or every panel visit would repeat work that already has an outcome.
    if (masksLoading || framesLoading) return;
    const wanted = photos.filter((p) => {
      if (tried.current.has(p.id)) return false;
      const state = byPhoto.get(p.id);
      if (!state) return false;
      const needsFrame = state.frameOutcome === null;
      // A mask row on the old recipe counts as missing, so the black bars get
      // redrawn as a blur.
      const maskRow = maskRows.find((r) => r.photo_id === p.id);
      const needsMask = p.needsMask
        && (!maskRow || (maskRow.outcome === "masked" && (maskRow.mask_recipe ?? null) !== MASK_RECIPE));
      return needsFrame || needsMask;
    }).slice(0, PER_PASS);
    if (!wanted.length) return;

    for (const photo of wanted) {
      // Marked here, before any of it starts, so the refresh after each
      // photograph cannot queue the ones still waiting a second time.
      tried.current.add(photo.id);
      queue.current.push({ photo, state: byPhoto.get(photo.id) ?? EMPTY });
    }
    pump();
  }, [photos, byPhoto, maskRows, masksLoading, framesLoading, pump]);

  /**
   * Record that a clinician has looked at these photographs and found nobody
   * identifiable in them.
   *
   * An UPDATE, not an insert: the row already exists, written by the pass
   * above when the model answered "no face". Only the two confirmation
   * columns can be written from a staff session - the grant in the migration
   * sees to that - so this cannot repoint a cover at another address.
   */
  const confirmNoFace = useCallback(async (photoIds: string[]) => {
    if (!photoIds.length) return;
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
      .in("photo_id", photoIds);
    if (error) throw error;
    await qc.invalidateQueries({ queryKey: ["patient-photo-masks"] });
  }, [qc]);

  return { byPhoto, confirmNoFace };
}

/**
 * Frame one photograph and, where it is a face, draw its cover.
 *
 * Never rejects: whatever goes wrong is written down as the outcome, so the
 * photographs beside it keep moving.
 */
async function prepareOne(photo: PhotoToPrepare, state: PhotoState): Promise<void> {
  try {
    // One call answers both questions, so a photograph that needs a frame
    // AND a cover costs one call, not two.
    const { data, error } = await supabase.functions.invoke("photo-face-boxes", {
      body: { photo_id: photo.id, area: photo.area ?? "" },
    });
    // A function can answer 200 with { error }, so both are checked - the
    // house convention for invoke in this app.
    if (error || data?.error) {
      const reason = String(data?.error ?? error?.message ?? "Unknown").slice(0, 300);
      if (state.frameOutcome === null) await recordFrame(photo, null, 0, "failed", reason);
      if (photo.needsMask) await recordMask(photo.id, { outcome: "failed", reason });
      return;
    }

    if (state.frameOutcome === null) {
      const framed = parseAreaBox(data?.boxes);
      await recordFrame(photo, framed?.box ?? null, framed?.confidence ?? null,
        framed ? "framed" : "not_found", null, data?.model);
    }

    if (photo.needsMask) await drawTheCover(photo.id, data);
  } catch (e) {
    const reason = reasonFor(e);
    // Recording a failure must not itself become an unhandled rejection.
    // Leave a useful diagnostic if the database refused the outcome as well.
    const writes: Promise<void>[] = [];
    if (state.frameOutcome === null) writes.push(recordFrame(photo, null, 0, "failed", reason));
    if (photo.needsMask) writes.push(recordMask(photo.id, { outcome: "failed", reason }));
    const results = await Promise.allSettled(writes);
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("Could not record the photo preparation outcome", result.reason);
      }
    }
  }
}

/**
 * What went wrong, in words somebody can act on.
 *
 * A database refusal is a plain object with a message, not an Error, and
 * reading only Errors turned every one of them into "Unknown".
 */
function reasonFor(e: unknown): string {
  const message = e instanceof Error
    ? e.message
    : (e as { message?: unknown } | null)?.message;
  return (typeof message === "string" && message ? message : "Unknown").slice(0, 300);
}

async function recordMask(
  photoId: string,
  fields: {
    outcome: string;
    masked_url?: string | null;
    reason?: string | undefined;
    confidence?: number | undefined;
    model?: string | undefined;
  },
) {
  // Insert first, then update only when this photograph already has an
  // outcome. PostgREST upserts require table-wide UPDATE privilege; separate
  // calls work with the deliberate column-level grants and cannot be used to
  // edit the clinician-confirmation columns.
  const values = { photo_id: photoId, mask_recipe: MASK_RECIPE, ...fields };
  const { error } = await supabase
    .from("patient_photo_masks")
    .insert(values as never);
  if (!error) return;
  // photo_id is the table's only unique key. A duplicate means this is a
  // redraw of an existing row, which is the one case that needs an update.
  if (error.code !== "23505") throw error;
  const update = supabase
    .from("patient_photo_masks")
    .update({ mask_recipe: MASK_RECIPE, ...fields } as never)
    .eq("photo_id", photoId);
  // A failure is never written over a cover that was drawn. Two passes can
  // reach the same photograph - a panel closed and reopened, two members of
  // staff on the same service - and the slower one's "failed" used to land on
  // top of the faster one's finished mask, hiding a photograph that was ready.
  const { error: updateError } = fields.outcome === "failed"
    ? await update.neq("outcome", "masked")
    : await update;
  if (updateError) throw updateError;
}

async function recordFrame(
  photo: PhotoToPrepare,
  box: NormalisedBox | null,
  confidence: number | null,
  outcome: string,
  reason?: string | null,
  model?: string,
) {
  const { error } = await supabase
    .from("patient_photo_frames" as never)
    .insert({
      photo_id: photo.id, box, confidence, outcome,
      reason: reason ?? null, model: model ?? null, area: photo.area ?? null,
    } as never);
  // A duplicate means another pass framed this photograph first. That is the
  // job done, not a failure - and treating it as one skipped the cover and
  // marked a photograph that had just been masked as failed.
  if (error && error.code !== "23505") throw error;
}

/** Draw the cover for one photograph and record what happened. */
async function drawTheCover(photoId: string, data: { boxes?: unknown; model?: string }) {
  const boxes = parseFaceBoxes(data?.boxes);
  if (!boxes) {
    // No face, or not sure enough to act on. Either way nothing is drawn and
    // the photograph stays withheld until a clinician says otherwise.
    const found = (data?.boxes as { faceFound?: unknown })?.faceFound;
    await recordMask(photoId, { outcome: found === false ? "no_face" : "unsure", model: data?.model });
    return;
  }

  const { data: photo } = await supabase
    .from("patient_photos").select("photo_url").eq("id", photoId).maybeSingle();
  if (!photo?.photo_url) {
    await recordMask(photoId, { outcome: "failed", reason: "The photograph could not be read" });
    return;
  }

  const blob = await maskPhoto(photo.photo_url, boxes);
  // Named for the recipe, so a redraw cannot be served from a cache holding
  // the black-barred copy under the same address.
  const path = `masked/${photoId}-${MASK_RECIPE}.jpg`;
  const { error: upload } = await supabase.storage
    .from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: true });
  if (upload) {
    await recordMask(photoId, { outcome: "failed", reason: upload.message.slice(0, 300) });
    return;
  }

  await recordMask(photoId, {
    outcome: "masked",
    masked_url: `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`,
    confidence: boxes.confidence,
    model: data?.model,
  });
}
