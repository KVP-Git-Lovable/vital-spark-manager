import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

/**
 * Where the eyes, the mouth and the treated area are in one patient photograph.
 *
 * It answers where things are and nothing else. The cover is drawn in the browser, which
 * has a canvas and whose every step - fetch to a blob URL, drawImage, fillRect,
 * toBlob, upload - is already proven in this app. No edge function here has
 * ever decoded or edited image bytes, and a clinical feature was not the place
 * to be the first.
 *
 * ── Why it takes a photo id and not a URL ──
 *
 * A caller handing over an address could point this at anything on the
 * internet and spend the clinic's AI credits on it. The id is looked up here,
 * so the only images this will ever look at are patient photographs the caller
 * is already allowed to read.
 *
 * ── Why the reply can say no ──
 *
 * A close-up of a cheek, an underarm or a hand has no eyes in it, and a model
 * asked to find eyes in one will sometimes invent them. So it is asked to
 * report whether it found a face at all, and how sure it is, and the client
 * refuses anything hesitant - see parseFaceBoxes. Nothing is written here: a
 * refusal costs a call and leaves the photograph withheld, which is the safe
 * end of the trade.
 *
 * ── The treatment area ──
 *
 * The clinic's records name the area in words - "left cheek area", "submental
 * region and neck" - and never in coordinates, so the showcase had no way to
 * crop to the thing a prospective patient is meant to be looking at. Passing
 * `area` asks for a box around it as well. Called without one, this behaves
 * exactly as it always has.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const MODEL = "google/gemini-2.5-flash";

const INSTRUCTIONS = `You locate facial features in a clinical dermatology photograph so they can be covered before the picture is shown to another patient.

Reply with JSON only:
{
  "faceFound": true | false,
  "confidence": 0.0 to 1.0,
  "eyes":  { "x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0 },
  "mouth": { "x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0 },
  "areaFound": true | false,
  "areaConfidence": 0.0 to 1.0,
  "treatmentArea": { "x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0 }
}

Rules:
- All coordinates are FRACTIONS of the image, from 0 to 1. x,y is the top-left corner. Never pixels.
- "eyes" is ONE box enclosing BOTH eyes together, from the outer corner of one to the outer corner of the other.
- "mouth" encloses both lips, closed or open.
- Many of these photographs are close-ups of a cheek, forehead, scalp, hand, arm, leg or back with no face in them. If you cannot see both eyes AND the mouth, reply faceFound false with confidence 0 and omit eyes and mouth.
- A face turned away, or with the mouth outside the frame, is faceFound false.
- confidence is how certain you are of the POSITIONS, not of the diagnosis. Be strict: if the boxes might be off by much, say so with a low number.

The treatment area, only when the caller names one:
- "treatmentArea" encloses the named body area so that it can be cropped to and shown to a prospective patient as evidence of a change.
- Frame it GENEROUSLY. Include enough surrounding skin for the area to be recognisable and for the change to be judged against its neighbours. A box tight to the lesion itself is useless to somebody deciding whether to book.
- Keep it well inside the frame edges where you can, and never report a box smaller than a tenth of the image in either direction.
- If the named area is not visible in this photograph, reply areaFound false with areaConfidence 0 and omit treatmentArea. Do not guess, and do not fall back to the whole image.
- areaConfidence is how certain you are of the POSITION of that box.`;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const apiKey = Deno.env.get("LOVABLE_API_KEY");
  if (!url || !anon) return json({ error: "Supabase is not configured" }, 500);
  if (!apiKey) return json({ error: "Lovable AI is not configured" }, 401);

  // A valid JWT only proves "some signed-in user, or the public anon key".
  // This spends credits and reads a patient photograph, so it asks who.
  const token = req.headers.get("Authorization") ?? "";
  if (!token.startsWith("Bearer ")) return json({ error: "Please sign in" }, 401);
  const caller = createClient(url, anon, { global: { headers: { Authorization: token } } });
  const { data: user, error: authError } = await caller.auth.getUser(token.slice(7));
  if (authError || !user.user) return json({ error: "Please sign in" }, 401);
  const { data: staff, error: staffError } = await caller.rpc("is_active_staff");
  if (staffError || !staff) return json({ error: "Only clinic staff can prepare patient photographs" }, 403);

  let photoId = "";
  let area = "";
  try {
    const body = (await req.json()) as { photo_id?: unknown; area?: unknown };
    photoId = String(body?.photo_id ?? "").trim();
    // Capped: this goes into the prompt, and the records hold short phrases
    // like "submental region and neck", never paragraphs.
    area = String(body?.area ?? "").trim().slice(0, 120);
  } catch {
    return json({ error: "Send a photo_id" }, 400);
  }
  if (!photoId) return json({ error: "Send a photo_id" }, 400);

  // Read through the CALLER's client, so RLS decides which photographs they
  // may have the position of.
  const { data: photo, error: photoError } = await caller
    .from("patient_photos").select("photo_url").eq("id", photoId).maybeSingle();
  if (photoError) return json({ error: photoError.message }, 500);
  if (!photo?.photo_url) return json({ error: "That photograph could not be read" }, 404);

  let response: Response;
  try {
    response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: INSTRUCTIONS },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: area
                  ? `Locate both eyes and the mouth in this photograph, or say there is no face. Also frame the treatment area, which the clinic's record calls: ${area}`
                  : "Locate both eyes and the mouth in this photograph, or say there is no face.",
              },
              { type: "image_url", image_url: { url: photo.photo_url } },
            ],
          },
        ],
      }),
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "The AI gateway could not be reached" }, 502);
  }

  if (!response.ok) {
    const text = await response.text();
    console.error("face boxes gateway error", response.status, text.slice(0, 300));
    // Passed through with its own status so the client can tell "out of
    // credits" from "try again", and so neither is mistaken for "no face".
    if (response.status === 429) return json({ error: "The AI is busy. Try again in a moment." }, 429);
    if (response.status === 402) return json({ error: "AI credits are exhausted." }, 402);
    return json({ error: "The AI could not look at this photograph." }, 502);
  }

  const payload = await response.json();
  let content = String(payload.choices?.[0]?.message?.content ?? "").trim();
  if (content.startsWith("```")) {
    content = content.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  }

  try {
    // Handed back as it came. Every judgement about whether these numbers may
    // be trusted lives in parseFaceBoxes, on the client, next to the code that
    // draws from them - one place, and the one that is unit tested.
    return json({ boxes: JSON.parse(content), model: MODEL });
  } catch {
    return json({ error: "The AI sent nothing readable back." }, 502);
  }
});
